import { getMeta, setMeta } from "../../db/database";
import type { KeyValueStore } from "./comoFunciona";

/** Guarda no banco local, já separado por usuário + empresa. */
export const metaStore: KeyValueStore = {
  get: (key) => getMeta(key),
  set: (key, value) => setMeta(key, value),
};
