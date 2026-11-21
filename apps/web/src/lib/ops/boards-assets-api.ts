/** Cliente da inclusão em lote de ativos num processo (`/ops/boards/assets/add`). */
import { requestOpsStrict } from "../ops-api";

export const MAX_BATCH_ASSETS = 500;

export interface AddAssetsToBoardInput {
  vehicle_ids: string[];
  stage_id: string;
}

export interface SkippedBoardAsset {
  vehicle_id: string;
  plate: string;
  reason: string;
}

export interface AddAssetsToBoardResponse {
  added: number;
  skipped: SkippedBoardAsset[];
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

const base = "/ops/boards";

export const boardsAssetsApi = {
  addAssets: (input: AddAssetsToBoardInput) =>
    requestOpsStrict<AddAssetsToBoardResponse>(`${base}/assets/add`, json("POST", input)),
};
