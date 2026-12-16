/**
 * One stylesheet for every property surface: the inspector rows and the pinned
 * stack above the body render the same row geometry, so the CSS is imported by
 * both rather than duplicated (a component that renders alone — the pinned
 * stack with the inspector collapsed — must still be styled).
 */
export const PROPS_CSS = `
.props-panel { display: flex; flex-direction: column; gap: 6px; margin: 4px 0 10px; }
.props-pinned { display: flex; flex-direction: column; gap: 4px; margin: 4px 0 10px; }
.props-toggle {
  display: flex; align-items: center; gap: 6px;
  background: transparent; border: 1px solid transparent; border-radius: 6px;
  color: var(--muted); font-size: 12px; padding: 3px 8px; cursor: pointer;
}
.props-toggle:hover, .props-toggle[aria-expanded="true"] {
  background: var(--hover); border-color: var(--border); color: var(--text);
}
.props-rows { display: flex; flex-direction: column; gap: 4px; }
.props-row {
  display: flex; align-items: center; gap: 8px;
  border: 1px solid var(--border); border-radius: 6px;
  background: var(--surface); padding: 4px 8px;
}
.props-field { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.props-key {
  color: var(--muted); font-size: 12px; min-width: 90px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.props-value {
  flex: 1; min-width: 0; background: transparent; border: 1px solid transparent;
  border-radius: 6px; color: var(--text); font-size: 12px; padding: 3px 6px;
}
.props-value:hover { border-color: var(--border); }
.props-value:focus { outline: 1px solid var(--accent); }
textarea.props-value { resize: vertical; line-height: 1.5; }
select.props-value { cursor: pointer; }
.props-hint { color: var(--muted); font-size: 11px; }
.props-refusal { color: var(--red); font-size: 12px; }
.props-row--readonly { background: var(--hover); }
.props-readonly-value {
  flex: 1; min-width: 0; color: var(--muted); font-size: 12px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.props-row-actions { display: flex; align-items: center; gap: 2px; }
.props-row-actions button {
  background: transparent; border: 1px solid transparent; border-radius: 6px;
  color: var(--muted); font-size: 11px; padding: 2px 6px; cursor: pointer;
}
.props-row-actions button:hover {
  background: var(--hover); border-color: var(--border); color: var(--text);
}
.props-row-actions button[aria-pressed="true"] { color: var(--accent); }
.props-add { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.props-add-trigger {
  background: transparent; border: 1px dashed var(--border); color: var(--muted);
  border-radius: 6px; padding: 3px 10px; font-size: 12px; cursor: pointer;
}
.props-add-trigger:hover { background: var(--hover); color: var(--text); }
.props-add-form {
  display: flex; flex-wrap: wrap; gap: 6px; align-items: center;
  background: var(--raised); border: 1px solid var(--border); border-radius: 10px;
  padding: 8px;
}
.props-add-form label { color: var(--muted); font-size: 12px; display: flex; gap: 6px; align-items: center; }
.props-add-form input {
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); font-size: 12px; padding: 3px 6px;
}
.props-add-form input:focus { outline: 1px solid var(--accent); }
.props-suggestions { display: flex; flex-wrap: wrap; gap: 4px; width: 100%; }
.props-suggestions button {
  background: var(--surface); border: 1px solid var(--border); border-radius: 6px;
  color: var(--text); font-size: 11px; padding: 2px 8px; cursor: pointer;
}
.props-suggestions button:hover { background: var(--hover); }
`;
