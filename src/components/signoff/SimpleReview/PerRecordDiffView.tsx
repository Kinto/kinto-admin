import DiffView from "@src/components/DiffView";
import AttachmentDiff from "@src/components/signoff/SimpleReview/AttachmentDiff";
import {
  useAttachmentDiffSideBySide,
  useShowDiffAllLines,
  useShowDiffExtraFields,
  useUnifiedDiff,
} from "@src/hooks/preferences";
import { useServerInfo } from "@src/hooks/session";
import type { Capabilities, RecordData } from "@src/types";
import { canFetchAttachments, omit, renderDisplayField } from "@src/utils";
import { diffJson as diff, diffArrays } from "diff";

export enum ChangeType {
  ADD = "add",
  REMOVE = "remove",
  UPDATE = "update",
  EMPTY_UPDATE = "empty_update",
}

export const EXTRA_FIELDS = ["last_modified", "schema"];

export interface PerRecordDiffViewProps {
  oldRecords: RecordData[];
  newRecords: RecordData[];
  displayFields?: string[];
}

export default function PerRecordDiffView({
  oldRecords,
  newRecords,
  displayFields,
}: PerRecordDiffViewProps) {
  const [showExtraFields, setShowExtraFields] = useShowDiffExtraFields();
  const [showAllLines, setShowAllLines] = useShowDiffAllLines();
  const [unifiedDiff, setUnifiedDiff] = useUnifiedDiff(false);
  const [attachmentSideBySide, setAttachmentSideBySide] =
    useAttachmentDiffSideBySide();
  const { data: serverInfo } = useServerInfo();

  const changes = findChangeTypes(
    oldRecords,
    newRecords,
    showExtraFields ? undefined : EXTRA_FIELDS
  );
  const hasDifferences = changes.length > 0;

  let diffContent;
  if (unifiedDiff) {
    // Compute diff on the whole collection
    const sortedOldRecords = oldRecords.sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    const sortedNewRecords = newRecords.sort((a, b) =>
      a.id.localeCompare(b.id)
    );
    const strippedOldRecords = showExtraFields
      ? sortedOldRecords
      : sortedOldRecords.map(r => omit(r, EXTRA_FIELDS));
    const strippedNewRecords = showExtraFields
      ? sortedNewRecords
      : sortedNewRecords.map(r => omit(r, EXTRA_FIELDS));
    diffContent = (
      <div className="card mb-4">
        <div className="card-body p-0">
          <DiffView
            source={strippedOldRecords}
            target={strippedNewRecords}
            allLines={showAllLines}
          />
        </div>
      </div>
    );
  } else {
    diffContent = changes.map(({ id, changeType, source, target }) => (
      <Diff
        key={id}
        id={id}
        changeType={changeType}
        source={source}
        target={target}
        allLines={showAllLines}
        attachmentSideBySide={attachmentSideBySide}
        displayFields={displayFields}
        capabilities={serverInfo?.capabilities}
      />
    ));
  }

  return (
    <div>
      <div className="form-check form-check-inline mb-3">
        <input
          className="form-check-input"
          type="checkbox"
          checked={showExtraFields}
          onChange={e => setShowExtraFields(e.currentTarget.checked)}
          id="showExtraFields"
        />
        <label className="form-check-label" htmlFor="showExtraFields">
          Show record timestamps
        </label>
      </div>

      <div className="form-check form-check-inline mb-3">
        <input
          className="form-check-input"
          type="checkbox"
          checked={showAllLines}
          onChange={e => setShowAllLines(e.currentTarget.checked)}
          id="showAllLines"
        />
        <label className="form-check-label" htmlFor="showAllLines">
          Show all lines
        </label>
      </div>

      <div className="form-check form-check-inline mb-3">
        <input
          className="form-check-input"
          type="checkbox"
          checked={attachmentSideBySide}
          onChange={e => setAttachmentSideBySide(e.currentTarget.checked)}
          id="attachmentSideBySide"
        />
        <label className="form-check-label" htmlFor="attachmentSideBySide">
          Attachment diffs side by side
        </label>
      </div>

      <div className="form-check form-check-inline mb-3">
        <input
          className="form-check-input"
          type="radio"
          id="perRecord"
          name="diffMode"
          checked={!unifiedDiff}
          onChange={() => setUnifiedDiff(false)}
        />
        <label className="form-check-label" htmlFor="perRecord">
          Per record
        </label>
      </div>

      <div className="form-check form-check-inline mb-3">
        <input
          className="form-check-input"
          type="radio"
          id="unified"
          name="diffMode"
          checked={unifiedDiff}
          onChange={() => setUnifiedDiff(true)}
        />
        <label className="form-check-label" htmlFor="unified">
          Entire collection
        </label>
      </div>
      {hasDifferences ? (
        diffContent
      ) : (
        <div className="text-center my-4 text-muted">No differences found.</div>
      )}
    </div>
  );
}

function Diff({
  id,
  changeType,
  source,
  target,
  allLines = false,
  attachmentSideBySide = false,
  displayFields,
  capabilities,
}: {
  id: string;
  changeType: ChangeType;
  source?: RecordData;
  target?: RecordData;
  allLines?: boolean;
  attachmentSideBySide?: boolean;
  displayFields?: string[];
  capabilities?: Capabilities;
}) {
  const attachmentChanged =
    source?.attachment &&
    target?.attachment &&
    source.attachment.hash !== target.attachment.hash;

  return (
    <div className="record-diff card mb-4" data-testid="record-diff">
      <div className="card-header">
        <DiffLabel changeType={changeType} />{" "}
        {formatDiffHeader({ source, target, displayFields })}
      </div>
      <div className="card-body p-0">
        <DiffView source={source} target={target} allLines={allLines} />
      </div>
      {attachmentChanged &&
        capabilities &&
        canFetchAttachments(capabilities) && (
          <div className="card-footer">
            <AttachmentDiff
              // Start over when the review reloads with different attachments.
              key={`${source.attachment.hash}:${target.attachment.hash}`}
              source={source}
              target={target}
              capabilities={capabilities}
              allLines={allLines}
              defaultSideBySide={attachmentSideBySide}
            />
          </div>
        )}
    </div>
  );
}

function DiffLabel({ changeType }: { changeType: ChangeType }) {
  switch (changeType) {
    case ChangeType.ADD:
      return <span className={"text-success"}>+++</span>;
    case ChangeType.REMOVE:
      return <span className={"text-danger"}>---</span>;
    case ChangeType.UPDATE:
      return (
        <>
          <span className={"text-success"}>++</span>
          <span className={"text-danger"}>--</span>
        </>
      );
    case ChangeType.EMPTY_UPDATE:
      return <span className={"text-secondary"}>[unchanged]</span>;
  }
}

export function formatDiffHeader({
  source,
  target,
  displayFields = [],
}: {
  source: RecordData;
  target: RecordData;
  displayFields: string[];
}) {
  const fields = [];

  for (const f of displayFields) {
    fields.push(
      <span>
        <label>{f}:</label> {renderDisplayField(target ?? source, f)}
      </span>
    );
  }

  fields.push(
    <span>
      <label>id:</label> {(target ?? source).id}
    </span>
  );

  return <>{fields}</>;
}

function recordsAreDifferent(a: RecordData, b: RecordData): boolean {
  return diff(a, b).filter(chunk => chunk.added || chunk.removed).length > 0;
}

interface RecordChange {
  id: string;
  source?: RecordData;
  target?: RecordData;
  changeType: ChangeType;
}

export function findChangeTypes(
  oldItems: RecordData[],
  newItems: RecordData[],
  fieldsToOmit?: string[]
): RecordChange[] {
  if (fieldsToOmit) {
    oldItems = oldItems.map(r => omit(r, fieldsToOmit));
    newItems = newItems.map(r => omit(r, fieldsToOmit));
  }

  const result: RecordChange[] = [];

  const differences = diffArrays(
    oldItems.map(r => r.id).sort(),
    newItems.map(r => r.id).sort()
  );

  for (const d of differences) {
    if (d.added) {
      for (const id of d.value) {
        result.push({
          id,
          target: newItems.find(r => r.id === id),
          changeType: ChangeType.ADD,
        });
      }
    } else if (d.removed) {
      for (const id of d.value) {
        result.push({
          id,
          source: oldItems.find(r => r.id === id),
          changeType: ChangeType.REMOVE,
        });
      }
    }
  }

  newItems.forEach(item => {
    const matchingOldItem = oldItems.find(r => r.id === item.id);

    if (!matchingOldItem) {
      return;
    }

    const hasChanges = recordsAreDifferent(matchingOldItem, item);
    const hasChangesWithoutExtraFields = item.last_modified
      ? recordsAreDifferent(
          omit(matchingOldItem, EXTRA_FIELDS),
          omit(item, EXTRA_FIELDS)
        )
      : hasChanges;

    if (hasChanges && !hasChangesWithoutExtraFields) {
      result.push({
        id: item.id,
        source: matchingOldItem,
        target: item,
        changeType: ChangeType.EMPTY_UPDATE,
      });
    } else if (hasChanges) {
      result.push({
        id: item.id,
        source: matchingOldItem,
        target: item,
        changeType: ChangeType.UPDATE,
      });
    }
  });

  return result.sort((a, b) => (a.id > b.id ? 1 : -1));
}
