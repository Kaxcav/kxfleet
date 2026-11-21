import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, Loader2, Paperclip, Plus, Trash2 } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "ui";
import {
  uploadVehicleDocument,
  vehicleDocumentsApi,
  vehicleDocumentsQueryKey,
  type VehicleDocument,
} from "../../lib/ops/vehicle-documents-api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { friendlyError } from "../shared/errors";
import { notify } from "../shared/notify";
import { ErrorState, WidgetSkeleton } from "../shared/states";
import {
  formatVehicleDocumentDate,
  formatVehicleDocumentSize,
  formatVehicleDocumentTitle,
  validateVehicleDocumentTitle,
  VEHICLE_DOCUMENT_ACCEPT,
  VEHICLE_DOCUMENT_DELETE_CONFIRM_WORD,
  VEHICLE_DOCUMENT_DELETE_SUCCESS_MESSAGE,
  VEHICLE_DOCUMENT_EMPTY_MESSAGE,
  VEHICLE_DOCUMENT_LIMIT_MESSAGE,
  VEHICLE_DOCUMENT_MAX_COUNT,
  VEHICLE_DOCUMENT_TITLE_MAX_LENGTH,
  VEHICLE_DOCUMENT_UPLOAD_SUCCESS_MESSAGE,
  vehicleDocumentDeleteConfirmDescription,
  vehicleDocumentFileProblem,
} from "./vehicle-documents-logic";

export interface VehicleDocumentsProps {
  vehicleId: string;
  canEdit: boolean;
}

export function VehicleDocuments({ vehicleId, canEdit }: VehicleDocumentsProps) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formProblem, setFormProblem] = useState("");
  const [deletingDoc, setDeletingDoc] = useState<VehicleDocument | null>(null);

  const docsQuery = useQuery({
    queryKey: vehicleDocumentsQueryKey(vehicleId),
    queryFn: () => vehicleDocumentsApi.list(vehicleId),
    enabled: Boolean(vehicleId),
  });

  const documents = docsQuery.data?.files ?? [];
  const isAtLimit = documents.length >= VEHICLE_DOCUMENT_MAX_COUNT;

  const resetAddDialog = () => {
    setTitle("");
    setSelectedFile(null);
    setFormProblem("");
  };

  const handleAddOpenChange = (open: boolean) => {
    if (uploadMutation.isPending) return;
    setAddOpen(open);
    if (!open) resetAddDialog();
  };

  const uploadMutation = useMutation({
    mutationFn: async ({ docTitle, file }: { docTitle: string; file: File }) =>
      uploadVehicleDocument(vehicleId, docTitle, file),
    onSuccess: (files) => {
      queryClient.setQueryData(vehicleDocumentsQueryKey(vehicleId), { files });
      notify.success(VEHICLE_DOCUMENT_UPLOAD_SUCCESS_MESSAGE);
      setAddOpen(false);
      resetAddDialog();
    },
    onError: (error) => {
      setFormProblem(
        friendlyError(error, {
          fallback: "Não foi possível enviar o documento do ativo.",
          keepDetail: true,
        }),
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (fileId: string) => vehicleDocumentsApi.remove(vehicleId, fileId),
    onSuccess: (_result, fileId) => {
      queryClient.setQueryData<{ files: VehicleDocument[] }>(
        vehicleDocumentsQueryKey(vehicleId),
        (current) => ({
          files: (current?.files ?? []).filter((doc) => doc.id !== fileId),
        }),
      );
      notify.success(VEHICLE_DOCUMENT_DELETE_SUCCESS_MESSAGE);
      setDeletingDoc(null);
    },
    onError: (error) => {
      notify.error(error, "Não foi possível excluir o documento do ativo.");
    },
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    const problem = vehicleDocumentFileProblem(file, documents.length);
    if (problem) {
      setFormProblem(problem);
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    setFormProblem("");
    if (!title.trim()) {
      const baseName = file.name.replace(/\.[^/.]+$/, "").trim();
      if (baseName) {
        setTitle(baseName.slice(0, VEHICLE_DOCUMENT_TITLE_MAX_LENGTH));
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const titleError = validateVehicleDocumentTitle(title);
    if (titleError) {
      setFormProblem(titleError);
      return;
    }
    const fileError = vehicleDocumentFileProblem(selectedFile, documents.length);
    if (fileError || !selectedFile) {
      setFormProblem(fileError || "Escolha um arquivo para enviar.");
      return;
    }
    setFormProblem("");
    uploadMutation.mutate({ docTitle: title.trim(), file: selectedFile });
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <FileText className="size-5" aria-hidden="true" />
          Documentos
        </CardTitle>
        {canEdit ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isAtLimit}
            onClick={() => setAddOpen(true)}
          >
            <Plus aria-hidden="true" />
            Adicionar documento
          </Button>
        ) : null}
      </CardHeader>
      <CardContent>
        {canEdit && isAtLimit ? (
          <p className="mb-3 text-xs text-muted-foreground" role="status">
            {VEHICLE_DOCUMENT_LIMIT_MESSAGE}
          </p>
        ) : null}

        {docsQuery.isPending ? (
          <WidgetSkeleton />
        ) : docsQuery.error ? (
          <ErrorState error={docsQuery.error} onRetry={() => void docsQuery.refetch()} />
        ) : documents.length === 0 ? (
          <p className="text-sm text-muted-foreground">{VEHICLE_DOCUMENT_EMPTY_MESSAGE}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Título do arquivo</TableHead>
                <TableHead>Anexado em</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {documents.map((doc) => {
                const displayTitle = formatVehicleDocumentTitle(doc);
                return (
                  <TableRow key={doc.id}>
                    <TableCell>
                      <div className="font-medium">{displayTitle}</div>
                      <div className="text-xs text-muted-foreground">
                        {doc.original_name ? `${doc.original_name} · ` : ""}
                        {formatVehicleDocumentSize(doc.bytes)}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatVehicleDocumentDate(doc.created_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1">
                        {doc.download_url ? (
                          <Button asChild variant="ghost" size="sm">
                            <a href={doc.download_url} target="_blank" rel="noopener noreferrer">
                              <ExternalLink aria-hidden="true" />
                              Abrir
                            </a>
                          </Button>
                        ) : null}
                        {canEdit ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={deleteMutation.isPending}
                            aria-label={`Deletar arquivo ${displayTitle}`}
                            onClick={() => setDeletingDoc(doc)}
                          >
                            <Trash2 aria-hidden="true" />
                            Deletar arquivo
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={addOpen} onOpenChange={handleAddOpenChange}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Adicionar documento</DialogTitle>
              <DialogDescription>
                Informe o título do arquivo e escolha um documento em PDF ou imagem (JPG, PNG ou WebP) de até 10 MB.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Label htmlFor="vehicle-document-title">Título do arquivo</Label>
              <Input
                id="vehicle-document-title"
                value={title}
                maxLength={VEHICLE_DOCUMENT_TITLE_MAX_LENGTH}
                placeholder="Ex.: CRLV 2026, Apólice de seguro, Laudo do tacógrafo"
                onChange={(event) => setTitle(event.target.value)}
                disabled={uploadMutation.isPending}
              />
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium leading-none">Arquivo</p>
              <input
                ref={fileInputRef}
                id="vehicle-document-file"
                type="file"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                accept={VEHICLE_DOCUMENT_ACCEPT}
                onChange={handleFileChange}
                disabled={uploadMutation.isPending}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploadMutation.isPending}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip aria-hidden="true" />
                  Escolher arquivo
                </Button>
                {selectedFile ? (
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {selectedFile.name} ({formatVehicleDocumentSize(selectedFile.size)})
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">Nenhum arquivo escolhido</span>
                )}
              </div>
            </div>

            {formProblem ? (
              <p className="text-xs text-status-fail" role="alert">
                {formProblem}
              </p>
            ) : null}

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={uploadMutation.isPending}
                onClick={() => handleAddOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={uploadMutation.isPending}>
                {uploadMutation.isPending ? (
                  <>
                    <Loader2 className="animate-spin" aria-hidden="true" />
                    Enviando…
                  </>
                ) : (
                  "Adicionar documento"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deletingDoc)}
        onOpenChange={(open) => {
          if (!open) setDeletingDoc(null);
        }}
        variant="typed"
        confirmWord={VEHICLE_DOCUMENT_DELETE_CONFIRM_WORD}
        title="Deletar arquivo"
        description={vehicleDocumentDeleteConfirmDescription(
          deletingDoc ? formatVehicleDocumentTitle(deletingDoc) : "",
        )}
        confirmLabel="Deletar arquivo"
        pending={deleteMutation.isPending}
        onConfirm={() => {
          if (deletingDoc) {
            deleteMutation.mutate(deletingDoc.id);
          }
        }}
      />
    </Card>
  );
}
