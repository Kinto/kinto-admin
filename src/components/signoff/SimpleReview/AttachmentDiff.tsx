import { TextDiffView } from "@src/components/DiffView";
import Spinner from "@src/components/Spinner";
import type { Attachment, Capabilities, RecordData } from "@src/types";
import { buildAttachmentUrl } from "@src/utils";
import { filesize } from "filesize";
import type { ReactNode } from "react";
import { useId, useState } from "react";

// Chosen by extension because attachment mimetypes are unreliable
// (https://github.com/Kinto/kinto-admin/issues/3367).
const TEXT_ATTACHMENT_EXTENSIONS = [
  ".txt",
  ".md",
  ".csv",
  ".pem",
  ".ftl",
  ".json",
  ".geojson",
  ".xml",
  ".svg",
  ".yaml",
  ".yml",
];
const MAX_ATTACHMENT_SIZE = 5_000_000;

function isTextAttachment({ filename }: Attachment): boolean {
  return TEXT_ATTACHMENT_EXTENSIONS.some(ext =>
    filename.toLowerCase().endsWith(ext)
  );
}

type ComparisonState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "loaded"; oldText: string; newText: string }
  | { status: "error"; error: Error };

export default function AttachmentDiff({
  source,
  target,
  capabilities,
  allLines,
  defaultSideBySide,
}: {
  source: RecordData;
  target: RecordData;
  capabilities: Capabilities;
  allLines: boolean;
  defaultSideBySide: boolean;
}) {
  const oldUrl = buildAttachmentUrl(source, capabilities);
  const newUrl = buildAttachmentUrl(target, capabilities);
  const [state, setState] = useState<ComparisonState>({ status: "idle" });
  const links = (
    <>
      Open the{" "}
      <a href={oldUrl} target="_blank" rel="noreferrer">
        old
      </a>{" "}
      or{" "}
      <a href={newUrl} target="_blank" rel="noreferrer">
        new
      </a>{" "}
      attachment.
    </>
  );

  if (
    !isTextAttachment(source.attachment) ||
    !isTextAttachment(target.attachment)
  ) {
    return (
      <div className="text-muted">
        Attachment contents can&apos;t be compared for this file type. {links}
      </div>
    );
  }
  const size = Math.max(source.attachment.size, target.attachment.size);
  if (size > MAX_ATTACHMENT_SIZE) {
    return (
      <div className="text-muted">
        Attachments are too large to compare ({filesize(size)}). {links}
      </div>
    );
  }
  const load = async () => {
    setState({ status: "loading" });
    try {
      setState({
        status: "loaded",
        ...(await fetchAttachmentTexts(oldUrl, newUrl)),
      });
    } catch (error) {
      setState({ status: "error", error });
    }
  };
  return (
    <details
      onToggle={e => {
        if (e.currentTarget.open && state.status === "idle") {
          load();
        }
      }}
    >
      <summary>Compare attachment contents</summary>
      <div className="mt-2">
        <ComparisonResult
          key={defaultSideBySide ? "side-by-side" : "unified"}
          state={state}
          links={links}
          allLines={allLines}
          defaultSideBySide={defaultSideBySide}
        />
      </div>
    </details>
  );
}

// Stays mounted while the <details> is closed, so view settings survive
// closing and reopening it.
function ComparisonResult({
  state,
  links,
  allLines,
  defaultSideBySide,
}: {
  state: ComparisonState;
  links: ReactNode;
  allLines: boolean;
  defaultSideBySide: boolean;
}) {
  const [sideBySide, setSideBySide] = useState(defaultSideBySide);
  const sideBySideId = useId();

  switch (state.status) {
    case "idle":
      return null;
    case "loading":
      return <Spinner />;
    case "error":
      return (
        <div className="text-danger">
          Could not fetch attachment contents ({state.error.message}). {links}
        </div>
      );
    case "loaded":
      if (state.oldText === state.newText) {
        return (
          <div className="text-muted">
            No differences in attachment contents.
          </div>
        );
      }
      return (
        <>
          <div className="d-flex align-items-center gap-3 mb-2">
            <div className="form-check form-check-inline m-0">
              <input
                className="form-check-input"
                type="checkbox"
                id={sideBySideId}
                checked={sideBySide}
                onChange={e => setSideBySide(e.currentTarget.checked)}
              />
              <label className="form-check-label" htmlFor={sideBySideId}>
                Side by side
              </label>
            </div>
          </div>
          <div className="attachment-diff" data-testid="attachment-diff">
            <TextDiffView
              oldText={state.oldText}
              newText={state.newText}
              sideBySide={sideBySide}
              allLines={allLines}
            />
          </div>
        </>
      );
  }
}

export async function fetchAttachmentTexts(
  oldUrl: string,
  newUrl: string
): Promise<{ oldText: string; newText: string }> {
  const [oldText, newText] = await Promise.all([
    fetchText(oldUrl),
    fetchText(newUrl),
  ]);
  // Most JSON attachments are minified onto one line, which makes a line diff
  // useless. Anything that isn't JSON on both sides is diffed as-is.
  try {
    return {
      oldText: JSON.stringify(JSON.parse(oldText), null, 2),
      newText: JSON.stringify(JSON.parse(newText), null, 2),
    };
  } catch {
    return { oldText, newText };
  }
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }
  return response.text();
}
