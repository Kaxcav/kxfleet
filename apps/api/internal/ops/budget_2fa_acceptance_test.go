package ops_test

import (
	"bytes"
	"context"
	"encoding/base32"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"

	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

func TestBudget2FAAcceptance(t *testing.T) {
	ctx := context.Background()
	env := newTestEnv(t)

	var partnerID, tenantA, tenantB, vehicleA, vehicleB uuid.UUID
	require.NoError(t, env.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx,
			`insert into partners (slug, name) values ('partner-2fa', 'Parceiro 2FA') returning id`,
		).Scan(&partnerID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into tenants (partner_id, slug, name) values ($1, 'tenant-2fa-a', 'Tenant 2FA A') returning id`,
			partnerID,
		).Scan(&tenantA); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into tenants (partner_id, slug, name) values ($1, 'tenant-2fa-b', 'Tenant 2FA B') returning id`,
			partnerID,
		).Scan(&tenantB); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx,
			`insert into vehicles (tenant_id, plate, kind, brand, model) values ($1, 'TFA1A23', 'truck', 'Volvo', 'FH') returning id`,
			tenantA,
		).Scan(&vehicleA); err != nil {
			return err
		}
		return tx.QueryRow(ctx,
			`insert into vehicles (tenant_id, plate, kind, brand, model) values ($1, 'TFB1B23', 'truck', 'Scania', 'R450') returning id`,
			tenantB,
		).Scan(&vehicleB)
	}))

	scopeA := kxdb.Scope{TenantID: tenantA, UserID: uuid.New(), PartnerID: partnerID}
	scopeB := kxdb.Scope{TenantID: tenantB, UserID: uuid.New(), PartnerID: partnerID}

	api := ops.NewAPI(env.svc)
	authRoutes := api.Routes()
	pubRoutes := api.PublicRoutes()

	doReq := func(handler http.Handler, method, path string, body any, scope *kxdb.Scope) *httptest.ResponseRecorder {
		t.Helper()
		var buf bytes.Buffer
		if body != nil {
			require.NoError(t, json.NewEncoder(&buf).Encode(body))
		}
		req := httptest.NewRequest(method, path, &buf)
		req.Header.Set("Content-Type", "application/json")
		if scope != nil {
			tenantID := scope.TenantID
			req = req.WithContext(httpx.WithPrincipal(req.Context(), httpx.Principal{
				Scope: *scope, ActiveTenantID: tenantID,
				// as rotas de /ops exigem papel; o segundo fator é só do administrador
				Memberships: []dbgen.Membership{{ScopeType: "tenant", TenantID: &tenantID, Role: "tenant_admin"}},
			}))
		}
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		return rec
	}

	// Autenticação obrigatória nas rotas administrativas de 2FA.
	unauthRec := doReq(authRoutes, http.MethodGet, "/budget-2fa", nil, nil)
	require.Equal(t, http.StatusUnauthorized, unauthRec.Code)

	// (f) Validações: ActivateBudget2FA com code vazio -> ErrValidation; sem enroll -> ErrNotFound.
	err := env.svc.ActivateBudget2FA(ctx, scopeA, "")
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrValidation))

	err = env.svc.ActivateBudget2FA(ctx, scopeA, "   ")
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrValidation))

	err = env.svc.ActivateBudget2FA(ctx, scopeA, "123456")
	require.Error(t, err)
	require.True(t, errors.Is(err, ops.ErrNotFound))

	// (e) Tenant sem enrollment + budget requires_2fa=true -> submit falha e não aprova.
	budgetB, err := env.svc.CreateBudget(ctx, scopeB, ops.BudgetApproval{
		TotalParts:  500,
		TotalLabor:  300,
		Requires2FA: true,
	}, "", vehicleB.String(), "")
	require.NoError(t, err)

	noEnrollRec := doReq(pubRoutes, http.MethodPost, "/budget_approval_2fa/"+budgetB.ExternalToken, map[string]any{
		"decision": "approve",
		"otp_code": "123456",
	}, nil)
	require.Equal(t, http.StatusBadRequest, noEnrollRec.Code)

	budgetsB, err := env.svc.ListBudgets(ctx, scopeB)
	require.NoError(t, err)
	require.Len(t, budgetsB, 1)
	require.Equal(t, "pending_approval", budgetsB[0].Status)

	// (a) Enroll -> Activate com código correto -> Status enabled=true.
	enrollRec := doReq(authRoutes, http.MethodPost, "/budget-2fa/enroll", nil, &scopeA)
	require.Equal(t, http.StatusOK, enrollRec.Code)
	var enrollBody struct {
		Secret     string `json:"secret"`
		OtpauthURI string `json:"otpauth_uri"`
	}
	require.NoError(t, json.Unmarshal(enrollRec.Body.Bytes(), &enrollBody))
	require.NotEmpty(t, enrollBody.Secret)
	require.True(t, strings.HasPrefix(enrollBody.OtpauthURI, "otpauth://totp/HyperFleet:aprovacao-orcamento?"))
	require.Contains(t, enrollBody.OtpauthURI, "secret="+enrollBody.Secret)
	require.NotContains(t, enrollBody.OtpauthURI, tenantA.String())

	// Ainda desativado antes de activate.
	statusBeforeRec := doReq(authRoutes, http.MethodGet, "/budget-2fa", nil, &scopeA)
	require.Equal(t, http.StatusOK, statusBeforeRec.Code)
	var statusBefore struct {
		Enabled     bool    `json:"enabled"`
		ActivatedAt *string `json:"activated_at"`
	}
	require.NoError(t, json.Unmarshal(statusBeforeRec.Body.Bytes(), &statusBefore))
	require.False(t, statusBefore.Enabled)
	require.Nil(t, statusBefore.ActivatedAt)

	rawSecret, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(enrollBody.Secret)
	require.NoError(t, err)
	require.Len(t, rawSecret, 20)

	activateStep := time.Now().UTC().Unix() / 30
	activateCode := ops.TotpCodeForStep(rawSecret, activateStep)
	wrongCode := "000000"
	if activateCode == wrongCode {
		wrongCode = "999999"
	}

	badActRec := doReq(authRoutes, http.MethodPost, "/budget-2fa/activate", map[string]string{"code": wrongCode}, &scopeA)
	require.Equal(t, http.StatusBadRequest, badActRec.Code)

	actRec := doReq(authRoutes, http.MethodPost, "/budget-2fa/activate", map[string]string{"code": activateCode}, &scopeA)
	require.Equal(t, http.StatusOK, actRec.Code)

	statusAfterRec := doReq(authRoutes, http.MethodGet, "/budget-2fa", nil, &scopeA)
	require.Equal(t, http.StatusOK, statusAfterRec.Code)
	var statusAfter struct {
		Enabled     bool    `json:"enabled"`
		ActivatedAt *string `json:"activated_at"`
	}
	require.NoError(t, json.Unmarshal(statusAfterRec.Body.Bytes(), &statusAfter))
	require.True(t, statusAfter.Enabled)
	require.NotNil(t, statusAfter.ActivatedAt)

	// Isolamento por tenant (RLS): tenantB continua sem 2FA.
	enabledB, activatedAtB, err := env.svc.Budget2FAStatus(ctx, scopeB)
	require.NoError(t, err)
	require.False(t, enabledB)
	require.Nil(t, activatedAtB)

	// (b) Semeie budget com requires_2fa=true; Submit com otp_code correto -> second_factor_verified true e aprovado.
	budgetA, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{
		TotalParts:  1200,
		TotalLabor:  450,
		Requires2FA: true,
	}, "", vehicleA.String(), "")
	require.NoError(t, err)

	// (c) otp_code errado -> falha.
	submitStep := time.Now().UTC().Unix()/30 + 1
	validSubmitCode := ops.TotpCodeForStep(rawSecret, submitStep)
	badSubmitCode := "111111"
	if validSubmitCode == badSubmitCode {
		badSubmitCode = "222222"
	}

	wrongOtpRec := doReq(pubRoutes, http.MethodPost, "/budget_approval_2fa/"+budgetA.ExternalToken, map[string]any{
		"decision": "approve",
		"otp_code": badSubmitCode,
	}, nil)
	require.Equal(t, http.StatusBadRequest, wrongOtpRec.Code)

	budgetsA, err := env.svc.ListBudgets(ctx, scopeA)
	require.NoError(t, err)
	require.Len(t, budgetsA, 1)
	require.Equal(t, "pending_approval", budgetsA[0].Status)

	okSubmitRec := doReq(pubRoutes, http.MethodPost, "/budget_approval_2fa/"+budgetA.ExternalToken, map[string]any{
		"decision": "approve",
		"otp_code": validSubmitCode,
	}, nil)
	require.Equal(t, http.StatusOK, okSubmitRec.Code)
	var okSubmitBody map[string]any
	require.NoError(t, json.Unmarshal(okSubmitRec.Body.Bytes(), &okSubmitBody))
	require.Equal(t, true, okSubmitBody["accepted"])
	require.Equal(t, "approved", okSubmitBody["status"])
	require.Equal(t, true, okSubmitBody["second_factor_verified"])

	budgetsAAfter, err := env.svc.ListBudgets(ctx, scopeA)
	require.NoError(t, err)
	require.Equal(t, "approved", budgetsAAfter[0].Status)

	// (d) Replay: mesmo código duas vezes -> 2ª falha ("já utilizado").
	replayRec := doReq(pubRoutes, http.MethodPost, "/budget_approval_2fa/"+budgetA.ExternalToken, map[string]any{
		"decision": "approve",
		"otp_code": validSubmitCode,
	}, nil)
	require.Equal(t, http.StatusBadRequest, replayRec.Code)
	require.Contains(t, replayRec.Body.String(), "já utilizado")

	// Budget com requires_2fa=false não exige OTP.
	budgetNo2FA, err := env.svc.CreateBudget(ctx, scopeA, ops.BudgetApproval{
		TotalParts:  100,
		TotalLabor:  50,
		Requires2FA: false,
	}, "", vehicleA.String(), "")
	require.NoError(t, err)
	no2faRec := doReq(pubRoutes, http.MethodPost, "/budget_approval_2fa/"+budgetNo2FA.ExternalToken, map[string]any{
		"decision": "approve",
	}, nil)
	require.Equal(t, http.StatusOK, no2faRec.Code)
	var no2faBody map[string]any
	require.NoError(t, json.Unmarshal(no2faRec.Body.Bytes(), &no2faBody))
	require.Equal(t, "approved", no2faBody["status"])
	require.Equal(t, false, no2faBody["second_factor_verified"])

	// Disable remove o enrollment.
	disableRec := doReq(authRoutes, http.MethodPost, "/budget-2fa/disable", nil, &scopeA)
	require.Equal(t, http.StatusOK, disableRec.Code)

	statusDisabledRec := doReq(authRoutes, http.MethodGet, "/budget-2fa", nil, &scopeA)
	require.Equal(t, http.StatusOK, statusDisabledRec.Code)
	var statusDisabled struct {
		Enabled     bool    `json:"enabled"`
		ActivatedAt *string `json:"activated_at"`
	}
	require.NoError(t, json.Unmarshal(statusDisabledRec.Body.Bytes(), &statusDisabled))
	require.False(t, statusDisabled.Enabled)
	require.Nil(t, statusDisabled.ActivatedAt)
}
