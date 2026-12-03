import { ulid } from "ulid";

export type IdPrefix =
  | "usr"
  | "ses"
  | "psk"
  | "key"
  | "aud"
  | "job"
  | "dom"
  | "mbx"
  | "ali"
  | "fld"
  | "msg"
  | "thr"
  | "att"
  | "rul"
  | "cnt"
  | "evt"
  | "ovr"
  | "bkt"
  | "bkg"
  | "psh"
  | "ntf"
  | "nte"
  | "nfld"
  | "tag"
  | "rev"
  | "natt"
  | "rfld"
  | "fed"
  | "art"
  | "fil";

export function newId(prefix: IdPrefix): string {
  return `${prefix}_${ulid().toLowerCase()}`;
}
