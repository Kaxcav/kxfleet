package identity

// Stub 501 not_implemented para as operações fora da Etapa 3 (o strict
// server exige a interface completa; Etapa 4+ substitui cada método pelo
// handler real do seu módulo).

import (
	"context"

	genapi "kxfleet/api/internal/gen/api"
)

func (unimplementedStrict) ListAlertRules(ctx context.Context, request genapi.ListAlertRulesRequestObject) (genapi.ListAlertRulesResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateAlertRule(ctx context.Context, request genapi.CreateAlertRuleRequestObject) (genapi.CreateAlertRuleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) DeleteAlertRule(ctx context.Context, request genapi.DeleteAlertRuleRequestObject) (genapi.DeleteAlertRuleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetAlertRule(ctx context.Context, request genapi.GetAlertRuleRequestObject) (genapi.GetAlertRuleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UpdateAlertRule(ctx context.Context, request genapi.UpdateAlertRuleRequestObject) (genapi.UpdateAlertRuleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListAlerts(ctx context.Context, request genapi.ListAlertsRequestObject) (genapi.ListAlertsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) AckAlert(ctx context.Context, request genapi.AckAlertRequestObject) (genapi.AckAlertResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ResolveAlert(ctx context.Context, request genapi.ResolveAlertRequestObject) (genapi.ResolveAlertResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListChecklists(ctx context.Context, request genapi.ListChecklistsRequestObject) (genapi.ListChecklistsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetChecklist(ctx context.Context, request genapi.GetChecklistRequestObject) (genapi.GetChecklistResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetChecklistPDF(ctx context.Context, request genapi.GetChecklistPDFRequestObject) (genapi.GetChecklistPDFResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) QueryDashboard(ctx context.Context, request genapi.QueryDashboardRequestObject) (genapi.QueryDashboardResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) DemoLive(ctx context.Context, request genapi.DemoLiveRequestObject) (genapi.DemoLiveResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) DemoSeed(ctx context.Context, request genapi.DemoSeedRequestObject) (genapi.DemoSeedResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ExportChecklistsXLSX(ctx context.Context, request genapi.ExportChecklistsXLSXRequestObject) (genapi.ExportChecklistsXLSXResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) Healthz(ctx context.Context, request genapi.HealthzRequestObject) (genapi.HealthzResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListNCCategories(ctx context.Context, request genapi.ListNCCategoriesRequestObject) (genapi.ListNCCategoriesResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListNonconformities(ctx context.Context, request genapi.ListNonconformitiesRequestObject) (genapi.ListNonconformitiesResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetNonconformity(ctx context.Context, request genapi.GetNonconformityRequestObject) (genapi.GetNonconformityResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UpdateNonconformity(ctx context.Context, request genapi.UpdateNonconformityRequestObject) (genapi.UpdateNonconformityResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateWorkOrderFromNC(ctx context.Context, request genapi.CreateWorkOrderFromNCRequestObject) (genapi.CreateWorkOrderFromNCResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListNotifications(ctx context.Context, request genapi.ListNotificationsRequestObject) (genapi.ListNotificationsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) MarkNotificationRead(ctx context.Context, request genapi.MarkNotificationReadRequestObject) (genapi.MarkNotificationReadResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ConfirmPhotos(ctx context.Context, request genapi.ConfirmPhotosRequestObject) (genapi.ConfirmPhotosResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) PresignPhotos(ctx context.Context, request genapi.PresignPhotosRequestObject) (genapi.PresignPhotosResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) IngestRUM(ctx context.Context, request genapi.IngestRUMRequestObject) (genapi.IngestRUMResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) Stream(ctx context.Context, request genapi.StreamRequestObject) (genapi.StreamResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) IngestSyncBatch(ctx context.Context, request genapi.IngestSyncBatchRequestObject) (genapi.IngestSyncBatchResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) SyncReference(ctx context.Context, request genapi.SyncReferenceRequestObject) (genapi.SyncReferenceResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListTemplates(ctx context.Context, request genapi.ListTemplatesRequestObject) (genapi.ListTemplatesResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListTemplateVersions(ctx context.Context, request genapi.ListTemplateVersionsRequestObject) (genapi.ListTemplateVersionsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetTemplate(ctx context.Context, request genapi.GetTemplateRequestObject) (genapi.GetTemplateResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetChecklistSeries(ctx context.Context, request genapi.GetChecklistSeriesRequestObject) (genapi.GetChecklistSeriesResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetAccessCatalog(ctx context.Context, request genapi.GetAccessCatalogRequestObject) (genapi.GetAccessCatalogResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetMyAccess(ctx context.Context, request genapi.GetMyAccessRequestObject) (genapi.GetMyAccessResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetAccessPolicy(ctx context.Context, request genapi.GetAccessPolicyRequestObject) (genapi.GetAccessPolicyResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) PutAccessPolicyDraft(ctx context.Context, request genapi.PutAccessPolicyDraftRequestObject) (genapi.PutAccessPolicyDraftResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) DeleteAccessPolicyDraft(ctx context.Context, request genapi.DeleteAccessPolicyDraftRequestObject) (genapi.DeleteAccessPolicyDraftResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) PublishAccessPolicyDraft(ctx context.Context, request genapi.PublishAccessPolicyDraftRequestObject) (genapi.PublishAccessPolicyDraftResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListAccessPolicyVersions(ctx context.Context, request genapi.ListAccessPolicyVersionsRequestObject) (genapi.ListAccessPolicyVersionsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetAccessPolicyVersion(ctx context.Context, request genapi.GetAccessPolicyVersionRequestObject) (genapi.GetAccessPolicyVersionResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) RestoreAccessPolicyVersion(ctx context.Context, request genapi.RestoreAccessPolicyVersionRequestObject) (genapi.RestoreAccessPolicyVersionResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetUserTemplateAccess(ctx context.Context, request genapi.GetUserTemplateAccessRequestObject) (genapi.GetUserTemplateAccessResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) SetUserTemplateAccess(ctx context.Context, request genapi.SetUserTemplateAccessRequestObject) (genapi.SetUserTemplateAccessResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateTemplate(ctx context.Context, request genapi.CreateTemplateRequestObject) (genapi.CreateTemplateResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ArchiveTemplate(ctx context.Context, request genapi.ArchiveTemplateRequestObject) (genapi.ArchiveTemplateResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateTemplateVersion(ctx context.Context, request genapi.CreateTemplateVersionRequestObject) (genapi.CreateTemplateVersionResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) PublishTemplateVersion(ctx context.Context, request genapi.PublishTemplateVersionRequestObject) (genapi.PublishTemplateVersionResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetTenant(ctx context.Context, request genapi.GetTenantRequestObject) (genapi.GetTenantResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UpdateTenant(ctx context.Context, request genapi.UpdateTenantRequestObject) (genapi.UpdateTenantResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) PresignTenantLogo(ctx context.Context, request genapi.PresignTenantLogoRequestObject) (genapi.PresignTenantLogoResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateTenant(ctx context.Context, request genapi.CreateTenantRequestObject) (genapi.CreateTenantResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetToday(ctx context.Context, request genapi.GetTodayRequestObject) (genapi.GetTodayResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListUnits(ctx context.Context, request genapi.ListUnitsRequestObject) (genapi.ListUnitsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateUnit(ctx context.Context, request genapi.CreateUnitRequestObject) (genapi.CreateUnitResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UpdateUnit(ctx context.Context, request genapi.UpdateUnitRequestObject) (genapi.UpdateUnitResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListUsers(ctx context.Context, request genapi.ListUsersRequestObject) (genapi.ListUsersResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) InviteUser(ctx context.Context, request genapi.InviteUserRequestObject) (genapi.InviteUserResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) SetDriverProfile(ctx context.Context, request genapi.SetDriverProfileRequestObject) (genapi.SetDriverProfileResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) SetMemberships(ctx context.Context, request genapi.SetMembershipsRequestObject) (genapi.SetMembershipsResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) SuspendUserInTenant(ctx context.Context, request genapi.SuspendUserInTenantRequestObject) (genapi.SuspendUserInTenantResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) ListVehicles(ctx context.Context, request genapi.ListVehiclesRequestObject) (genapi.ListVehiclesResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) CreateVehicle(ctx context.Context, request genapi.CreateVehicleRequestObject) (genapi.CreateVehicleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetVehicleByQR(ctx context.Context, request genapi.GetVehicleByQRRequestObject) (genapi.GetVehicleByQRResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetVehicle(ctx context.Context, request genapi.GetVehicleRequestObject) (genapi.GetVehicleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UpdateVehicle(ctx context.Context, request genapi.UpdateVehicleRequestObject) (genapi.UpdateVehicleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) BlockVehicle(ctx context.Context, request genapi.BlockVehicleRequestObject) (genapi.BlockVehicleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetVehicleHealth(ctx context.Context, request genapi.GetVehicleHealthRequestObject) (genapi.GetVehicleHealthResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) GetVehicleTimeline(ctx context.Context, request genapi.GetVehicleTimelineRequestObject) (genapi.GetVehicleTimelineResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UnblockVehicle(ctx context.Context, request genapi.UnblockVehicleRequestObject) (genapi.UnblockVehicleResponseObject, error) {
	return nil, errNotImplemented
}

func (unimplementedStrict) UpdateTemplateVersionSchema(ctx context.Context, request genapi.UpdateTemplateVersionSchemaRequestObject) (genapi.UpdateTemplateVersionSchemaResponseObject, error) {
	return nil, errNotImplemented
}

