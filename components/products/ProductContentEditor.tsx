// components/products/ProductContentEditor.tsx
// Repeatable editors for product info sections and the nutrition table.

"use client";

import { PlusCircle, Trash2, ArrowUp, ArrowDown } from "react-feather";
import {
  MAX_INFO_DESCRIPTION,
  MAX_INFO_SECTIONS,
  MAX_INFO_TITLE,
  parseInfoSections,
  parseNutrition,
} from "@/lib/validations/productContent";

/* ------------------ Types (form state — plain strings) ------------------ */

export type InfoLinkDraft = { label: string; href: string };

export type InfoSectionDraft = {
  title: string;
  description: string;
  links: InfoLinkDraft[];
};

export type NutritionRowDraft = {
  label: string;
  value: string;
  indented: boolean;
};

/* ------------------ Helpers ------------------ */

/** DB / API value → editor rows. Bad data becomes an empty list (max 5). */
export function toInfoSectionDrafts(raw: unknown): InfoSectionDraft[] {
  return parseInfoSections(raw)
    .items.slice(0, MAX_INFO_SECTIONS)
    .map((section) => ({
      title: section.title,
      description: section.description,
      links: (section.links ?? []).map((link) => ({
        label: link.label,
        href: link.href ?? "",
      })),
    }));
}

export function toNutritionDrafts(raw: unknown): NutritionRowDraft[] {
  return parseNutrition(raw).items.map((row) => ({
    label: row.label,
    value: row.value,
    indented: row.indented,
  }));
}

/**
 * Editor rows → API payload.
 * Fully empty rows are dropped; half-filled rows are kept so the API can show a clear error.
 */
export function cleanInfoSections(drafts: InfoSectionDraft[]) {
  return drafts
    .map((section) => {
      const links = section.links
        .map((link) => ({ label: link.label.trim(), href: link.href.trim() }))
        .filter((link) => link.label || link.href)
        .map((link) => (link.href ? link : { label: link.label }));
      return {
        title: section.title.trim(),
        description: section.description.trim(),
        ...(links.length > 0 ? { links } : {}),
      };
    })
    .filter((section) => section.title || section.description || section.links)
    // Cap at 5 — matches field1–field5 columns on store_products
    .slice(0, MAX_INFO_SECTIONS);
}

export function cleanNutrition(drafts: NutritionRowDraft[]) {
  return drafts
    .map((row) => ({
      label: row.label.trim(),
      value: row.value.trim(),
      indented: row.indented,
    }))
    .filter((row) => row.label || row.value);
}

/** Move one item up (-1) or down (+1) in a list */
function moveItem<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction;
  if (target < 0 || target >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

const inputClass =
  "w-full border rounded p-2 focus:outline-none focus:ring focus:ring-blue-200 disabled:bg-gray-50";

function RowButtons({
  index,
  total,
  disabled,
  onMove,
  onRemove,
  removeLabel,
}: {
  index: number;
  total: number;
  disabled?: boolean;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  removeLabel: string;
}) {
  if (disabled) return null;
  return (
    <div className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={() => onMove(-1)}
        disabled={index === 0}
        className="p-1.5 rounded border text-gray-600 hover:bg-gray-100 disabled:opacity-30"
        aria-label="Move up"
      >
        <ArrowUp size={14} />
      </button>
      <button
        type="button"
        onClick={() => onMove(1)}
        disabled={index === total - 1}
        className="p-1.5 rounded border text-gray-600 hover:bg-gray-100 disabled:opacity-30"
        aria-label="Move down"
      >
        <ArrowDown size={14} />
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="p-1.5 rounded border text-red-600 hover:bg-red-50"
        aria-label={removeLabel}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

/* ------------------ Info sections editor ------------------ */

export function InfoSectionsEditor({
  value,
  onChange,
  disabled,
}: {
  value: InfoSectionDraft[];
  onChange: (next: InfoSectionDraft[]) => void;
  disabled?: boolean;
}) {
  const sections = value ?? [];
  const atLimit = sections.length >= MAX_INFO_SECTIONS;

  const updateSection = (index: number, patch: Partial<InfoSectionDraft>) => {
    onChange(sections.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  const updateLink = (sectionIndex: number, linkIndex: number, patch: Partial<InfoLinkDraft>) => {
    const links = sections[sectionIndex].links.map((l, i) =>
      i === linkIndex ? { ...l, ...patch } : l,
    );
    updateSection(sectionIndex, { links });
  };

  return (
    <div className="space-y-3">
      {sections.length === 0 && (
        <p className="text-sm text-gray-500">
          No info sections yet. Add up to {MAX_INFO_SECTIONS} blocks like
          &quot;Usage&quot;, &quot;Storage&quot; or &quot;Goes well with&quot;.
        </p>
      )}

      {sections.map((section, index) => (
        <div key={index} className="border rounded p-3 space-y-2 bg-gray-50/50">
          <div className="flex items-start gap-2">
            <div className="flex-1">
              <label className="block mb-1 text-sm font-medium">
                Field label <span className="text-red-500">*</span>
                <span className="ml-2 text-xs font-normal text-gray-500">
                  max {MAX_INFO_TITLE} characters
                </span>
              </label>
              <input
                value={section.title}
                onChange={(e) =>
                  updateSection(index, {
                    title: e.target.value.slice(0, MAX_INFO_TITLE),
                  })
                }
                disabled={disabled}
                maxLength={MAX_INFO_TITLE}
                placeholder="e.g. Usage"
                className={inputClass}
              />
              <p className="mt-1 text-xs text-gray-500 text-right">
                {section.title.length}/{MAX_INFO_TITLE}
              </p>
            </div>
            <div className="pt-7">
              <RowButtons
                index={index}
                total={sections.length}
                disabled={disabled}
                onMove={(direction) => onChange(moveItem(sections, index, direction))}
                onRemove={() => onChange(sections.filter((_, i) => i !== index))}
                removeLabel="Remove section"
              />
            </div>
          </div>

          <div>
            <label className="block mb-1 text-sm font-medium">
              Field value
              <span className="ml-2 text-xs font-normal text-gray-500">
                max {MAX_INFO_DESCRIPTION} characters
              </span>
            </label>
            <textarea
              value={section.description}
              onChange={(e) =>
                updateSection(index, {
                  description: e.target.value.slice(0, MAX_INFO_DESCRIPTION),
                })
              }
              disabled={disabled}
              maxLength={MAX_INFO_DESCRIPTION}
              rows={3}
              className={inputClass}
            />
            <p className="mt-1 text-xs text-gray-500 text-right">
              {section.description.length}/{MAX_INFO_DESCRIPTION}
            </p>
          </div>

          <div>
            <label className="block mb-1 text-sm font-medium">
              Links <span className="text-xs font-normal text-gray-500">(optional)</span>
            </label>

            <div className="space-y-2">
              {section.links.map((link, linkIndex) => (
                <div key={linkIndex} className="flex gap-2">
                  <input
                    value={link.label}
                    onChange={(e) => updateLink(index, linkIndex, { label: e.target.value })}
                    disabled={disabled}
                    placeholder="Label, e.g. Basmati rice"
                    className={inputClass}
                  />
                  <input
                    value={link.href}
                    onChange={(e) => updateLink(index, linkIndex, { href: e.target.value })}
                    disabled={disabled}
                    placeholder="/rice or https://… (optional)"
                    className={inputClass}
                  />
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(index, {
                          links: section.links.filter((_, i) => i !== linkIndex),
                        })
                      }
                      className="p-2 rounded border text-red-600 hover:bg-red-50 shrink-0"
                      aria-label="Remove link"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {!disabled && (
              <button
                type="button"
                onClick={() =>
                  updateSection(index, {
                    links: [...section.links, { label: "", href: "" }],
                  })
                }
                className="mt-2 text-sm text-blue-600 flex items-center gap-1"
              >
                <PlusCircle size={14} /> Add link
              </button>
            )}
          </div>
        </div>
      ))}

      {!disabled && !atLimit && (
        <button
          type="button"
          onClick={() => onChange([...sections, { title: "", description: "", links: [] }])}
          className="px-3 py-2 border rounded text-sm flex items-center gap-2 hover:bg-gray-50"
        >
          <PlusCircle size={16} /> Add additional product information
        </button>
      )}

      {!disabled && atLimit && (
        <p className="text-sm text-gray-500">
          Maximum of {MAX_INFO_SECTIONS} info sections (field1–field5).
        </p>
      )}
    </div>
  );
}

/* ------------------ Nutrition editor ------------------ */

export function NutritionEditor({
  value,
  onChange,
  disabled,
}: {
  value: NutritionRowDraft[];
  onChange: (next: NutritionRowDraft[]) => void;
  disabled?: boolean;
}) {
  const rows = value ?? [];

  const updateRow = (index: number, patch: Partial<NutritionRowDraft>) => {
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  return (
    <div className="space-y-2">
      {rows.length === 0 && (
        <p className="text-sm text-gray-500">
          No nutrition rows yet. Add rows like &quot;Energy&quot; → &quot;1500 kJ&quot;.
        </p>
      )}

      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap md:flex-nowrap items-center gap-2">
          <input
            value={row.label}
            onChange={(e) => updateRow(index, { label: e.target.value })}
            disabled={disabled}
            placeholder="Label, e.g. Fat"
            className={`${inputClass} md:flex-1 ${row.indented ? "md:ml-6" : ""}`}
          />
          <input
            value={row.value}
            onChange={(e) => updateRow(index, { value: e.target.value })}
            disabled={disabled}
            placeholder="Value, e.g. 14 g"
            className={`${inputClass} md:w-48`}
          />
          {/* Indented = sub-row, e.g. "of which saturates" under "Fat" */}
          <label className="flex items-center gap-1 text-sm text-gray-700 shrink-0">
            <input
              type="checkbox"
              checked={row.indented}
              onChange={(e) => updateRow(index, { indented: e.target.checked })}
              disabled={disabled}
            />
            Indented
          </label>
          <RowButtons
            index={index}
            total={rows.length}
            disabled={disabled}
            onMove={(direction) => onChange(moveItem(rows, index, direction))}
            onRemove={() => onChange(rows.filter((_, i) => i !== index))}
            removeLabel="Remove nutrition row"
          />
        </div>
      ))}

      {!disabled && (
        <button
          type="button"
          onClick={() => onChange([...rows, { label: "", value: "", indented: false }])}
          className="px-3 py-2 border rounded text-sm flex items-center gap-2 hover:bg-gray-50"
        >
          <PlusCircle size={16} /> Add nutrition row
        </button>
      )}
    </div>
  );
}
