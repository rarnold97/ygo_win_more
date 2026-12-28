import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CatalogCard } from "./catalog";
import { edit, toReferenceSession, type Workspace } from "./workspace";
import {
  autosave,
  decodeWorkspace,
  encodeWorkspace,
  maxSessionBytes,
  readFragment,
  restore,
  shareFragment,
  sharePrefix,
} from "./sessions";
import { workerRequest } from "./workerRequest";
import "./sessions.css";

type Props = {
  workspace: Workspace | null;
  catalog: ReadonlyMap<number, CatalogCard>;
  onOpen: (next: Workspace) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
};

function download(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function Sessions({ workspace, catalog, onOpen, busy, setBusy }: Props) {
  const latest = useRef({ workspace, onOpen });
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [restoreWarning, setRestoreWarning] = useState("");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);

  useLayoutEffect(() => {
    latest.current = { workspace, onOpen };
  }, [workspace, onOpen]);
  useEffect(() => {
    // Keep both stored slots untouched after a partial restore until the first edit.
    if (!workspace || (restoreWarning && workspace.revision === 0)) return;
    setRestoreWarning("");
    try {
      autosave(workspace);
      setWarning("");
    } catch {
      setWarning(
        "Autosave failed. Download your workspace before closing this tab.",
      );
    }
  }, [workspace, restoreWarning]);

  useEffect(() => {
    async function load() {
      const hash = location.hash;
      const shared = hash.startsWith(sharePrefix);
      if (!shared && latest.current.workspace) return;
      pending.current?.abort();
      const controller = (pending.current = new AbortController());
      const { signal } = controller;
      setError("");
      setBusy(true);
      let local: Workspace | null = null;
      try {
        if (!latest.current.workspace)
          local = await restore(catalog, signal, setRestoreWarning);
        if (signal.aborted) return;
        if (shared) {
          const incoming = await decodeWorkspace(
            await readFragment(hash),
            catalog,
            signal,
          );
          if (signal.aborted) return;
          if (latest.current.workspace || !local)
            latest.current.onOpen(incoming);
          else if (
            window.confirm(
              "Open the shared workspace? You can recover your saved draft.",
            )
          )
            latest.current.onOpen(
              edit(local, { type: "replace", workspace: incoming }),
            );
          else latest.current.onOpen(local);
        } else if (local && !latest.current.workspace)
          latest.current.onOpen(local);
      } catch (reason) {
        if (signal.aborted) return;
        if (local && !latest.current.workspace) latest.current.onOpen(local);
        setError(
          (shared ? "Cannot open share link. " : "Cannot restore autosave. ") +
            String(reason),
        );
      } finally {
        if (!signal.aborted) {
          if (shared && hash === location.hash)
            history.replaceState(history.state, "", "#calculator");
          setBusy(false);
        }
      }
    }
    void load();
    window.addEventListener("hashchange", load);
    return () => {
      window.removeEventListener("hashchange", load);
      pending.current?.abort();
    };
  }, [catalog, setBusy]);

  async function run(
    action: "file" | "share" | "reference" | "save",
    file?: File,
  ) {
    pending.current?.abort();
    const controller = (pending.current = new AbortController());
    const { signal } = controller;
    setBusy(true);
    setError("");
    setLink("");
    try {
      if (file) {
        if (file.size > maxSessionBytes)
          throw Error("Session exceeds the 2 MiB size limit.");
        const next = await decodeWorkspace(await file.text(), catalog, signal);
        if (!signal.aborted) {
          latest.current.onOpen(next);
          dialog.current?.close();
        }
      } else if (workspace) {
        if (action === "reference") {
          const { json } = await workerRequest(
            "export",
            { session: toReferenceSession(workspace) },
            signal,
          );
          if (!signal.aborted) download("reference-session.json", json);
        } else if (action === "share") {
          const fragment = await shareFragment(workspace);
          if (!signal.aborted) {
            setCopied(false);
            setLink(location.origin + location.pathname + fragment);
          }
        } else
          download("calculator-workspace.json", encodeWorkspace(workspace));
      }
    } catch (reason) {
      if (!signal.aborted) setError(String(reason));
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const preparing = workspace?.entryOrder.some(
    (id) => workspace.entries[id].needsPreparation,
  );
  return (
    <>
      <button
        onClick={() => {
          setLink("");
          setError("");
          dialog.current?.showModal();
        }}
      >
        Sessions
      </button>
      {restoreWarning && (
        <small role="alert" className="calc-warning">
          {restoreWarning}
        </small>
      )}
      {warning && (
        <small className="calc-warning" role="alert">
          {warning}
        </small>
      )}
      {busy && !dialog.current?.open && (
        <small role="status">Checking saved session…</small>
      )}
      {error && !dialog.current?.open && (
        <small className="calc-warning" role="alert">
          {error}
        </small>
      )}
      <dialog
        ref={dialog}
        className="calc-sessions"
        aria-label="Calculator sessions"
        onClose={() => {
          setError("");
          setLink("");
        }}
      >
        <header>
          <h2>Sessions</h2>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <p>
          Edits autosave in this browser. Open a workspace or reference
          calculator JSON file up to 2 MiB.
        </p>
        <label className="calc-drop">
          Open session file
          <input
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void run("file", file);
            }}
          />
        </label>
        {workspace && (
          <>
            <h3>Full workspace</h3>
            <p>
              Includes all sections, settings and pins. Anyone with the link can
              read this deck. The previous draft stays private.
            </p>
            <div className="calc-actions">
              <button
                className="primary"
                disabled={busy}
                onClick={() => run("save")}
              >
                Download workspace
              </button>
              <button disabled={busy} onClick={() => run("share")}>
                Create share link
              </button>
            </div>
            {link && (
              <>
                <input
                  aria-label="Share link"
                  readOnly
                  value={link}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      setCopied(true);
                    } catch {
                      setError("Select the link and copy it manually.");
                    }
                  }}
                >
                  {copied ? "Copied" : "Copy link"}
                </button>
              </>
            )}
            <h3>Reference calculator</h3>
            <p>
              Main Deck only. Omits Extra and Side copies, artwork passcodes,
              physical order, pins, work and storage settings.
            </p>
            <button
              disabled={busy || preparing}
              onClick={() => run("reference")}
            >
              Export reference JSON
            </button>
            {preparing && <small> Waiting for card data…</small>}
          </>
        )}
        {busy && <p role="status">Checking session…</p>}
        {error && (
          <p className="calc-warning" role="alert">
            {error}
          </p>
        )}
      </dialog>
    </>
  );
}
