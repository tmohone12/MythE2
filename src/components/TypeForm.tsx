"use client";

import { useState } from "react";
import type { FormSaveResult } from "@/components/FileForm";
import { FIELD_KINDS, type FieldDef, type FileType } from "@/world/types";

type TypeOption = { id: string; name: string };

interface DraftField {
  key: string;
  label: string;
  kind: FieldDef["kind"];
  required: boolean;
  targetTypeId: string;
  role: string;
}

function toDraft(fields: FieldDef[]): DraftField[] {
  return fields.map((field) => ({
    key: field.key,
    label: field.label,
    kind: field.kind,
    required: Boolean(field.required),
    targetTypeId: field.targetTypeId ?? "",
    role: field.role ?? "",
  }));
}

export function TypeForm({
  type,
  types,
  onSave,
  submitLabel,
}: {
  type?: FileType;
  types: TypeOption[];
  onSave: (formData: FormData) => Promise<FormSaveResult>;
  submitLabel: string;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [fields, setFields] = useState<DraftField[]>(
    type
      ? toDraft(type.fields)
      : [
          {
            key: "",
            label: "Explanation",
            kind: "longtext",
            required: true,
            targetTypeId: "",
            role: "explanation",
          },
        ],
  );

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const result = await onSave(new FormData(event.currentTarget));
    setPending(false);
    if (result.error) setError(result.error);
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="stack">
      {type ? <input type="hidden" name="typeId" value={type.id} /> : null}
      <label>
        Name
        <input name="name" defaultValue={type?.name ?? ""} required />
      </label>
      <label>
        Used as
        <select name="designation" defaultValue={type?.designation ?? ""}>
          <option value="">A general file</option>
          <option value="character">A character</option>
          <option value="place">A place</option>
          <option value="definition">A shared definition</option>
        </select>
      </label>
      <p className="note">
        Shared definitions, such as a race or culture, appear inline on any character that points at them.
      </p>
      {fields.map((field, index) => (
        <div className="field-editor" key={`${field.key}-${index}`}>
          <input type="hidden" name="fieldKey" value={field.key} />
          <input type="hidden" name="fieldRole" value={field.role} />
          <input type="hidden" name="fieldRequired" value={field.required ? "yes" : "no"} />
          <div className="field-editor-grid">
            <label>
              Field
              <input
                name="fieldLabel"
                value={field.label}
                onChange={(event) =>
                  setFields((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, label: event.target.value } : item,
                    ),
                  )
                }
                required
              />
            </label>
            <label>
              Kind
              <select
                name="fieldKind"
                value={field.kind}
                onChange={(event) =>
                  setFields((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index
                        ? { ...item, kind: event.target.value as FieldDef["kind"] }
                        : item,
                    ),
                  )
                }
              >
                {FIELD_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind === "referenceList" ? "list of links" : kind === "reference" ? "link" : kind}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Links to
              <select
                name="fieldTarget"
                value={field.targetTypeId}
                onChange={(event) =>
                  setFields((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, targetTypeId: event.target.value } : item,
                    ),
                  )
                }
                disabled={field.kind !== "reference" && field.kind !== "referenceList"}
              >
                <option value="">—</option>
                {types.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="button"
              type="button"
              onClick={() => setFields((current) => current.filter((_, itemIndex) => itemIndex !== index))}
            >
              Remove
            </button>
          </div>
          <label className="checks">
            <span>
              <input
                type="checkbox"
                checked={field.required}
                onChange={(event) =>
                  setFields((current) =>
                    current.map((item, itemIndex) =>
                      itemIndex === index ? { ...item, required: event.target.checked } : item,
                    ),
                  )
                }
              />{" "}
              Required
            </span>
          </label>
        </div>
      ))}
      <div className="actions">
        <button
          className="button"
          type="button"
          onClick={() =>
            setFields((current) => [
              ...current,
              {
                key: "",
                label: "",
                kind: "text",
                required: false,
                targetTypeId: "",
                role: "",
              },
            ])
          }
        >
          Add field
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="actions">
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
