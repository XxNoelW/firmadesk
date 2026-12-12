import { WorkerEntrypoint } from "cloudflare:workers";
import worker from "./index.ts";
import { deleteByEduwId } from "./account-delete.ts";

export default worker;

// Private door for EDUW Account (the "payhub" worker): when someone deletes
// their EDUW Account, payhub asks FirmaDesk to forget them too.
export class EduwHooks extends WorkerEntrypoint<Env> {
  async deleteAccount(eduwId: string): Promise<{ deleted: number }> {
    const deleted = await deleteByEduwId(this.env, String(eduwId || ""));
    console.log(JSON.stringify({ message: "eduw account deleted", deleted }));
    return { deleted };
  }
}
