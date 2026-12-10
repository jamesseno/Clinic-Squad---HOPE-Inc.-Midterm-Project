"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import styles from "./SearchAutocomplete.module.css";

export interface SearchSuggestion {
  id: string;
  label: string;
  detail?: string;
  value: string;
}

type SuggestionLoader = (query: string, signal: AbortSignal) => Promise<readonly SearchSuggestion[]>;

interface SearchAutocompleteProps {
  id?: string;
  name?: string;
  label: string;
  fieldClassName?: string;
  inputClassName?: string;
  value: string;
  onValueChange: (value: string) => void;
  onSelect?: (suggestion: SearchSuggestion) => void;
  suggestions: readonly SearchSuggestion[];
  loadSuggestions?: SuggestionLoader;
  placeholder?: string;
  maxLength?: number;
  disabled?: boolean;
  loading?: boolean;
  unavailable?: boolean;
  serverFiltered?: boolean;
}

export function useDebouncedSearch(value: string) {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (value === debounced) return;
    const timer = window.setTimeout(() => setDebounced(value), 250);
    return () => window.clearTimeout(timer);
  }, [debounced, value]);

  return debounced;
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return text;
  const pattern = query.split(/\s+/).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  // The capturing group puts the matched substrings at odd indexes.
  return text.split(new RegExp(`(${pattern})`, "gi")).map((part, index) =>
    index % 2 ? <mark className={styles.match} key={index}>{part}</mark> : part,
  );
}

export default function SearchAutocomplete({
  id, name, label, fieldClassName, inputClassName, value, onValueChange, onSelect, suggestions, loadSuggestions,
  placeholder, maxLength = 100, disabled, loading, unavailable, serverFiltered = false,
}: SearchAutocompleteProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listId = `${inputId}-suggestions`;
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const keyboardNavigation = useRef(false);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [lookup, setLookup] = useState<{
    query: string;
    loader: SuggestionLoader;
    suggestions: readonly SearchSuggestion[] | null;
  } | null>(null);
  const expanded = open && !disabled;
  const query = value.trim();
  const remoteQuery = useDebouncedSearch(loadSuggestions && expanded ? query : "");
  const usesRemoteResults = Boolean(loadSuggestions && query);
  const currentLookup = lookup?.query === query && lookup.loader === loadSuggestions ? lookup : null;
  const searching = loading || (usesRemoteResults && !currentLookup);
  const failed = unavailable || currentLookup?.suggestions === null;
  const needle = query.toLowerCase();
  const source = usesRemoteResults ? currentLookup?.suggestions ?? [] : suggestions;
  const matches = needle && !serverFiltered && !usesRemoteResults
    ? source.filter((item) => `${item.label} ${item.detail ?? ""} ${item.value}`.toLowerCase().includes(needle))
    : source;
  const options = searching || failed ? [] : matches.slice(0, 8);
  const active = options.findIndex((item) => item.id === activeId);

  function dismiss() {
    keyboardNavigation.current = false;
    setOpen(false);
    setActiveId(null);
  }

  useEffect(() => {
    if (!expanded) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
        setActiveId(null);
      }
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded]);

  useEffect(() => {
    if (!loadSuggestions || !expanded || !remoteQuery || query !== remoteQuery) return;
    const controller = new AbortController();
    void loadSuggestions(remoteQuery, controller.signal)
      .then((results) => {
        if (!controller.signal.aborted) {
          setLookup({ query: remoteQuery, loader: loadSuggestions, suggestions: results });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLookup({ query: remoteQuery, loader: loadSuggestions, suggestions: null });
        }
      });
    return () => controller.abort();
  }, [expanded, loadSuggestions, query, remoteQuery]);

  useEffect(() => {
    if (!expanded || active < 0 || !keyboardNavigation.current) return;
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
    keyboardNavigation.current = false;
  }, [active, expanded]);

  function select(item: SearchSuggestion) {
    if (onSelect) onSelect(item);
    else onValueChange(item.value);
    input.current?.focus();
    dismiss();
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape" && expanded) {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    } else if (event.key === "Enter" && expanded) {
      const selection = active >= 0 ? options[active] : onSelect ? options[0] : undefined;
      if (selection || onSelect) event.preventDefault();
      if (selection) select(selection);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (!options.length) return;
      const next = event.key === "ArrowDown"
        ? (active + 1) % options.length
        : active <= 0 ? options.length - 1 : active - 1;
      keyboardNavigation.current = true;
      setActiveId(options[next].id);
    }
  }

  const message = searching ? "Searching…" : failed ? "Suggestions unavailable" : "No matches found";

  return (
    <div className={`${styles.field}${fieldClassName ? ` ${fieldClassName}` : ""}`} ref={root}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) dismiss(); }}>
      <label htmlFor={inputId}>{label}</label>
      <div className={styles.control}>
        <input
          ref={input}
          id={inputId}
          name={name}
          className={`${styles.input}${inputClassName ? ` ${inputClassName}` : ""}`}
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={keyDown}
          onChange={(event) => {
            setActiveId(null);
            setOpen(true);
            onValueChange(event.target.value);
          }}
        />
        {value && !disabled && (
          <button type="button" className={styles.clear} aria-label={`Clear ${label.toLowerCase()}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onValueChange("");
              setActiveId(null);
              setOpen(true);
              input.current?.focus();
            }}>
            <span aria-hidden="true">×</span>
          </button>
        )}
        {expanded && (
          <div className={styles.dropdown}>
            {!options.length && <div className={styles.status} role="status">{searching && <span className={styles.spinner} aria-hidden="true" />}{message}</div>}
            <ul ref={list} className={styles.options} id={listId} role="listbox" aria-label={`${label} suggestions`} aria-busy={searching || undefined}>
              {options.map((item, index) => (
                <li key={item.id} id={`${listId}-${index}`} role="option" aria-selected={active === index}
                  className={styles.option} onMouseMove={() => setActiveId(item.id)}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => select(item)}>
                  <span className={styles.title}><Highlight text={item.label} query={query} /></span>
                  {item.detail && <span className={styles.detail}><Highlight text={item.detail} query={query} /></span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
