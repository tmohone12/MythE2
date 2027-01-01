"use client";

import { useState } from "react";
import { PLACE_KINDS, parentPickerOptions } from "@/world/places";
import type { FieldDef, FileType, World, WorldFile } from "@/world/types";

type Option = { id: string; name: string };

export interface FormSaveResult {
  error?: string;
  saved?: boolean;
}

export function FileForm({
  type,
  file,
  optionsByType,
  world,
  onSave,
  submitLabel,
}: {
  type: FileType;
  file?: WorldFile;
  optionsByType: Record<string, Option[]>;
  world?: World;
  onSave: (formData: FormData) => Promise<FormSaveResult>;
  submitLabel: string;
}) {
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setSaved(false);
    const result = await onSave(new FormData(event.currentTarget));
    setPending(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setSaved(Boolean(result.saved));
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="stack">
      {file ? <input type="hidden" name="fileId" value={file.id} /> : null}
      <input type="hidden" name="typeId" value={type.id} />
      <label>
        Name
        <input name="name" defaultValue={file?.name ?? ""} required />
      </label>
      {type.fields.map((field) => (
        <FieldInput
          key={field.key}
          field={field}
          file={file}
          type={type}
          options={
            field.key === "parent" && type.designation === "place" && world
              ? parentPickerOptions(world, file?.id)
              : field.targetTypeId
                ? (optionsByType[field.targetTypeId] ?? [])
                : []
          }
        />
      ))}
      {error ? <p className="error">{error}</p> : null}
      {file && saved && !pending ? <p className="ok">Saved. Player pages now show these values.</p> : null}
      <div className="actions">
        <button className="button" type="submit" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

function FieldInput({
  field,
  file,
  type,
  options,
}: {
  field: FieldDef;
  file?: WorldFile;
  type: FileType;
  options: Option[];
}) {
  const value = file?.values[field.key];
  if (field.key === "kind" && type.designation === "place") {
    return (
      <label>
        Kind
        <select name={field.key} defaultValue={typeof value === "string" ? value : ""}>
          <option value="">None</option>
          {PLACE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </select>
        <span className="note">Optional. Use region, realm, city, district, building, room, wilderness, or other.</span>
      </label>
    );
  }
  if (field.kind === "longtext") {
    return (
      <label>
        {field.label}
        <textarea name={field.key} defaultValue={typeof value === "string" ? value : ""} required={field.required} />
      </label>
    );
  }
  if (field.kind === "number") {
    return (
      <label>
        {field.label}
        <input
          name={field.key}
          type="number"
          defaultValue={typeof value === "number" ? String(value) : ""}
          required={field.required}
        />
      </label>
    );
  }
  if (field.kind === "reference") {
    return (
      <label>
        {field.label}
        <select name={field.key} defaultValue={typeof value === "string" ? value : ""} required={field.required}>
          <option value="">None</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        {field.key === "parent" && type.designation === "place" ? (
          <span className="note">
            Choose the larger place this sits inside. Create the parent first, then the child.
          </span>
        ) : null}
      </label>
    );
  }
  if (field.kind === "referenceList") {
    const selected = new Set(Array.isArray(value) ? value : []);
    return (
      <fieldset className="checks">
        <legend className="note">{field.label}</legend>
        {options.map((option) => (
          <label key={option.id}>
            <input
              type="checkbox"
              name={field.key}
              value={option.id}
              defaultChecked={selected.has(option.id)}
            />
            {option.name}
          </label>
        ))}
      </fieldset>
    );
  }
  return (
    <label>
      {field.label}
      <input name={field.key} defaultValue={typeof value === "string" ? value : ""} required={field.required} />
    </label>
  );
}
