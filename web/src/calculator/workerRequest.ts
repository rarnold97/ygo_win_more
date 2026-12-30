import type {
  ExportPayload,
  ImportPayload,
  PreparePayload,
  Reply,
  SessionReply,
  ErrorReply,
  Request,
} from "./protocol";
import type { ReferenceSession } from "./workspace";

// Session validation can run while an odds job has a pending exact upgrade.
export async function workerRequest(
  action: "import" | "export" | "prepare",
  payload: ImportPayload | ExportPayload | PreparePayload,
  signal?: AbortSignal,
): Promise<SessionReply<ReferenceSession>> {
  signal?.throwIfAborted();
  const worker = new Worker("/calculator-worker.js", { type: "module" });
  let cancel: () => void;
  try {
    return await new Promise<SessionReply<ReferenceSession>>(
      (resolve, reject) => {
        cancel = () => reject(signal?.reason);
        signal?.addEventListener("abort", cancel, { once: true });
        worker.onerror = (event) =>
          reject(
            Error(event.message || "Cannot load the local calculation engine."),
          );
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (data.status === "ready")
            resolve(data.payload as SessionReply<ReferenceSession>);
          else
            reject(
              Error(
                (data.payload as ErrorReply).message ||
                  "Invalid session response.",
              ),
            );
        };
        worker.postMessage({ revision: 0, action, payload } satisfies Request);
      },
    );
  } finally {
    signal?.removeEventListener("abort", cancel!);
    worker.terminate();
  }
}
