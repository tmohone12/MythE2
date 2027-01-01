"use client";

import { useMemo, useState } from "react";

export interface ListedModel {
  id: string;
  name: string;
  contextLength?: number;
  promptPrice?: number;
  completionPrice?: number;
}

function formatPrice(value: number | undefined): string {
  if (value === undefined) return "";
  if (value < 0) return "varies";
  if (value === 0) return "free";
  if (value < 0.01) return `$${value.toFixed(4)}`;
  if (value < 1) return `$${value.toFixed(3)}`;
  return `$${value.toFixed(2)}`;
}

function priceLine(model: ListedModel): string {
  const prompt = formatPrice(model.promptPrice);
  const completion = formatPrice(model.completionPrice);
  if (!prompt && !completion) return "";
  if (prompt && completion) return `${prompt} in / ${completion} out per 1M`;
  return `${prompt || completion} per 1M`;
}

export function ModelPicker({
  models,
  current,
  loading,
  error,
  onPick,
}: {
  models: ListedModel[];
  current: string;
  loading: boolean;
  error: string;
  onPick: (id: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return models;
    return models.filter((model) => model.id.toLowerCase().includes(query) || model.name.toLowerCase().includes(query));
  }, [filter, models]);

  return (
    <div className="model-picker">
      <label>
        Find a model
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Type a name or id"
          autoComplete="off"
        />
      </label>
      {loading ? <p className="note">Loading models…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="model-list" role="listbox" aria-label="Models">
        {visible.length === 0 && !loading ? <p className="note">No models match that search.</p> : null}
        {visible.map((model) => {
          const selected = model.id === current;
          const price = priceLine(model);
          return (
            <button
              key={model.id}
              type="button"
              role="option"
              aria-selected={selected}
              className={selected ? "model-option current" : "model-option"}
              onClick={() => onPick(model.id)}
            >
              <strong>{model.name}</strong>
              <span>{model.id}</span>
              <span>
                {model.contextLength ? `${model.contextLength.toLocaleString()} context` : ""}
                {model.contextLength && price ? " · " : ""}
                {price}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
