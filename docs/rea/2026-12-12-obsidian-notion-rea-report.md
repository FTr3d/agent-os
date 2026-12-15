# REA report — Obsidian 1.15.1 and Notion Desktop 7.46.1

Recorded 2026-12-12. Static analysis only; **no application was launched or executed**. Produced with
the REA plugin (`rea-agents 6.7.0`) through Hermes, for the Agent OS notes-substrate work.

The machine-readable ledger is exported at
**`/opt/data/agent-os/rea/2026-12-12-obsidian-notion-evidence.json`** — 184,536,153 bytes, 6 retained
records, 0 unknown revisions. It lives outside git on purpose. Re-read it with
`inspect_analysis_view` using `source: {kind: "retained-evidence", evidence_id: "…"}` or with
`rea inspect-evidence-bundle`; nothing needs re-analysing to page it again.

## 1. Subjects

| Target                              | Acquired from                                                              | Artifact analysed                     | Size          | SHA-256                                                            |
| ----------------------------------- | -------------------------------------------------------------------------- | ------------------------------------- | ------------- | ------------------------------------------------------------------ |
| Obsidian 1.15.1 (Linux x86-64)      | `obsidianmd/obsidian-releases` GitHub release `v1.15.1`                    | `obsidian.AppImage`                   | 138,240,796 B | `515ff49bb263d08841069adc46002dae94562e5041fb7762b3a1dcb7be10a51a` |
| ↳ main executable                   | AppImage, `--appimage-extract` (unpack only)                               | `squashfs-root/obsidian` (ELF x86_64) | 224,775,416 B | `8717095d19b174ce389aef4ccb587d6f4b672b63b6543e7730ea0e9fbc123a4f` |
| ↳ application bundle                | same                                                                       | `resources/obsidian.asar`             | 24,715,194 B  | `42bf7f34782752f159d63c17ac6bac4ad01dd55709578f9879f76f8295abb2eb` |
| ↳ Electron bootstrap                | same                                                                       | `resources/app.asar`                  | 73,443 B      | — (bootstraps `obsidian.asar`)                                     |
| Notion Desktop 7.46.1 (Windows x64) | `notion.so/desktop/windows/download` → `desktop-release.notion-static.com` | `Notion Setup 7.46.1.exe` (NSIS)      | 118,414,664 B | `5003368508168b3c27d38407550e2a796a2126d126c3fb982e897a574e015e5b` |
| ↳ app bundle                        | 7-Zip extraction of the NSIS installer                                     | `resources/app.asar`                  | 8,130,525 B   | `a1ddc48a19f3e0f9876dff8880f1736e8829c6fb31260219e36392592f630160` |

Obsidian's bundle is internally split: `app.asar` (73 KB) is the bootstrap, `obsidian.asar` (24.7 MB)
is the application. Notion ships **no Linux build**; the Windows installer is the only shipped desktop
artifact, and its Electron payload is platform-independent JavaScript.

## 2. Evidence ledger

| Evidence ID                                                           | Subject                  | Operation                                                                 | Confidence | Retention       |
| --------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------- | ---------- | --------------- |
| `ev_a396e3ada9080579510b24b9564c56a1c552e81564bea0b1ca84e40accc137e9` | `squashfs-root/obsidian` | `inspect_electron_fuses`                                                  | observed   | complete-record |
| `ev_bc97f94a8dca45c188dd31c821a675f8a33fa7ca781d80877dea8a84e644195e` | `obsidian.asar`          | `analyze_javascript_application` (whole archive; provider timeout)        | derived    | complete-record |
| `ev_8fc4da54cadc7186a4ac8381dc27fc6bf09df0854c826c7bf05789956bc8ec1c` | `obsidian.asar`          | `inspect_analysis_view` summary (app.js selected)                         | derived    | complete-record |
| `ev_75332462d980fa8584718d865242c704a5fd819f293224fa6e1a2d7750c2fd2f` | `app.asar` (Notion)      | `analyze_javascript_application`, `integrity_policy: record-and-continue` | derived    | complete-record |
| `ev_07ab93bf6a0e46e0ab265e32a7b5bfc5a6e2bdc4137962bdb3b1c117db973967` | `app.asar` (Notion)      | `inspect_analysis_view` summary                                           | derived    | complete-record |
| `ev_0d49b8cdafc399c5b198267d4d8dbe997bf553205019f7d2c157f482246b6770` | `obsidian.asar`          | failed `analyze_javascript_application` (provider timeout, 300 s)         | derived    | complete-record |

The first Obsidian attempt analysed the entire 24.7 MB archive and hit the 300 s provider budget.
Retrying with `source_paths: ["app.js"]` completed. That is a coverage fact, not an error to hide:
one file was analysed, and the rest of the archive was inventoried only.

## 3. Obsidian — findings

### 3.1 Electron fuses (observed, not inferred)

| Fuse                                    | State    | Implication                            |
| --------------------------------------- | -------- | -------------------------------------- |
| `RunAsNode`                             | disabled | `ELECTRON_RUN_AS_NODE` is not honoured |
| `EnableNodeCliInspectArguments`         | disabled | the app ignores `--inspect`            |
| `OnlyLoadAppFromAsar`                   | disabled | code beside `app.asar` would be loaded |
| `GrantFileProtocolExtraPrivileges`      | enabled  | `file://` keeps extra privileges       |
| `EnableCookieEncryption`                | enabled  | —                                      |
| `EnableEmbeddedAsarIntegrityValidation` | disabled | —                                      |
| `WasmTrapHandlers`                      | enabled  | —                                      |

Fuse state does not prove the app cannot enable an inspector by other means; it means the two
standard routes are closed. This is why every step below was static.

### 3.2 Command surface — 275 identifiers, 47 namespaces

This is the strongest feature evidence in the report: a command that ships in the registry is a
feature that exists in this build. Counts per namespace:

`editor` 76 · `workspace` 26 · `app` 21 · `webviewer` 10 · `sync` 10 · `dev` 9 · `publish` 9 ·
`file-explorer` 8 · `canvas` 8 · `bookmarks` 8 · `bases` 6 · `theme` 5 · `plugin` 5 · `window` 4 ·
`daily` 4 · `markdown` 4 · `workspaces` 4 · `history` 4 · `note-composer` 3 · `base` 3 ·
`property` 3 · `backlink` 3 · `search` 3 · `graph` 3 · `outgoing-links` 2 · `properties` 2 ·
`snippet` 2 · `template` 2 · `outline` 2 · `audio-recorder` 2 · `daily-notes` 2 · `open-with-default-app` 2 ·
`plugins` 2 · `footnotes` 1 · `tag-pane` 1 · `slides` 1 · `random` 1 · `switcher` 1 ·
`command-palette` 1 · `global-search` 1 · `file-recovery` 1 · `mobile` 1 · `persist` 1 · `tab` 1 ·
`xml`/`xmlns`/`xlink`/`snippets` (markup and asset identifiers, not user commands).

### 3.3 `editor` — the complete 76-verb list

`add-cursor-above`, `add-cursor-below`, `attach-file`, `clear-formatting`, `configure-toolbar`,
`context-menu`, `copy`, `cut`, `cycle-list-checklist`, `delete-paragraph`, `download-attachments`,
`focus`, `focus-` (sic), `fold-all`, `fold-less`, `fold-more`, `follow-link`, `go-end`, `go-start`,
`indent-list`, `insert-blockquote`, `insert-callout`, `insert-codeblock`, `insert-embed`,
`insert-footnote`, `insert-horizontal-rule`, `insert-link`, `insert-mathblock`, `insert-table`,
`insert-tag`, `insert-wikilink`, `move-caret-down`, `move-caret-left`, `move-caret-right`,
`move-caret-up`, `open-link-in-new-leaf`, `open-link-in-new-split`, `open-link-in-new-window`,
`open-search`, `open-search-replace`, `paste`, `redo`, `rename-heading`, `save-file`,
`set-heading`, `set-heading-0` … `set-heading-6`, `swap-line-down`, `swap-line-up`, `table-` (sic),
`toggle-blockquote`, `toggle-bold`, `toggle-bullet-list`, `toggle-checklist-status`, `toggle-code`,
`toggle-comments`, `toggle-fold`, `toggle-fold-properties`, `toggle-highlight`, `toggle-inline-math`,
`toggle-italics`, `toggle-keyboard`, `toggle-line-numbers`, `toggle-numbered-list`,
`toggle-readable-line-length`, `toggle-source`, `toggle-spellcheck`, `toggle-strikethrough`,
`unfold-all`, `unindent-list`, `undo`.

Identifiers ending in `-` (`focus-`, `table-`) are literal prefixes in the bundle, most likely built
by concatenation; they are reported as observed rather than repaired.

### 3.4 Namespaces worth knowing

- **`markdown`**: `add-alias`, `add-metadata-property`, `clear-metadata-properties`, `toggle-preview`
  — aliases are a first-class command, not a resolution detail.
- **`property`**: `read`, `set`, `remove` — three verbs, nothing else. Any property API should start
  and stop here.
- **`backlink`**: `open`, `open-backlinks`, `toggle-backlinks-in-document` — mentions can render
  inside the note as well as in a panel.
- **`bookmarks`**: `bookmark-current-heading`, `bookmark-current-search`, `bookmark-current-section`,
  `bookmark-current-view`, `bookmark-all-tabs`, `bookmarks-menu`, `open`, `unbookmark-current-view` —
  bookmarks address headings, searches and views, not only files.
- **`note-composer`**: `merge-file`, `split-file`, `extract-heading`.
- **`file-explorer`**: `duplicate-file`, `move-file`, `new-file`, `new-file-in-current-tab`,
  `new-file-in-new-pane`, `new-folder`, `open`, `reveal-active-file`.
- **`workspace`**: `split-horizontal`, `split-vertical`, `toggle-pin`, `toggle-stacked-tabs`,
  `goto-last-tab`, `undo-close-pane`, `copy-path`, `copy-full-path`, `copy-url`, `export-pdf`,
  `edit-file-title`, `move-to-new-window`, `new-tab`, `new-window`, `next-tab`, `previous-tab`,
  `close`, `close-others`, `close-others-tab-group`, `close-tab-group`, `close-window`, `delete`,
  `load`, `open-in-new-window`, `save`, `show-trash`.
- **`bases` / `base`**: `bases:add-item`, `bases:add-view`, `bases:change-view`, `bases:copy-table`,
  `bases:insert`, `bases:new-file`; `base:create`, `base:query`, `base:views`. A `.base` carries named
  views and is queryable.
- **`canvas`**: `convert-to-file`, `edge-menu`, `export-as-image`, `jump-to-group`, `new-file`,
  `node-connection-drop-menu`, `node-menu`, `selection-menu`.
- **`app`**: `migrate-frontmatter`, `delete-file`, `show-tab-switcher`, `open-another-vault`,
  `open-sandbox-vault`, `switch-vault`, `toggle-default-new-pane-mode`, `show-debug-info`,
  `show-release-notes`, `open-settings`, `reload`, `open-help`.
- **Singletons**: `graph:open-local`, `daily-notes:goto-next`, `daily-notes:goto-prev`,
  `tag-pane:open`, `outline:open-for-current`, `audio-recorder:start`, `slides:start`,
  `file-recovery:open`, `global-search:open`, `search:context`.

### 3.5 Bundle composition

28 JavaScript files, 11.53 MB total. `app.js` is 3,365,654 B and is the application. Vendored
libraries account for the rest: `lib/mathjax/obsidian-mathjax.js` (1,139,224 B),
`lib/defuddle.full.js` (750,220 B), `lib/pele.min.js` (733,670 B — editor layer),
`quicklook.js` (634,942 B, macOS integration), `lib/prism.min.js` (576,531 B). Only `app.js` was
analysed; the libraries were identified by size and path, not analysed.

## 4. Notion Desktop — findings

### 4.1 What the desktop app is

The asar is **8.1 MB across 174 files** with 1,108 modules and 849,833 AST nodes. That is a shell:
the product UI is loaded from the web. The renderer chunks present are the wrapper, not the notes
product. **Analysing this artifact cannot enumerate Notion's note features**; that requires the web
application, which sits behind authentication.

### 4.2 What the shell does contain

- **`ClientMcpHostWorker.js`** — an MCP host running inside the client process.
- **`SqliteServer.js`** plus a bundled **`better-sqlite3`** — local storage in the client.
- **`notion-meeting-notes-host.exe`** — a separate native process for meeting notes.
- Electron surface: 16 browser windows, 54 explicit web preferences, 26 IPC operations of which only
  **3 use literal channel names** (22 are dynamic and therefore unresolved), 6 sender-validation
  observations, 0 resolved context-bridge members from the selected sources.

### 4.3 Integrity

Four unpacked native addons contradict the asar's declared hashes: `progress_bar.node`,
`win_utils.node`, `winregistry.node`, `better_sqlite3.node`. The analysis ran with
`integrity_policy: record-and-continue`, so those bytes are retained as **untrusted**. This is
consistent with repacking or signing after archive creation; it is not evidence of tampering, and
it is not evidence of integrity either.

## 5. Coverage and limits

- Obsidian: application graph **partial** — 20,372 semantic unknowns retained as explicit unknowns;
  graph coverage incomplete by the producer's own declaration.
- Notion: semantic graph **partial** — 4,793 unknowns; 88 of 91 inventoried files were outside the
  selected source scope.
- Both: static only. Neither target was executed, so nothing here establishes runtime behaviour,
  reachability, or that a literal is reachable in practice.
- Command and channel lists are string literals observed in the bundle. Presence is evidence that an
  identifier ships; it is not evidence that its feature is complete, reachable, or enabled.
- Library files inside the Obsidian bundle were inventoried, not analysed.

## 6. What this report changed

Consumed by `docs/superpowers/specs/2026-12-12-notes-as-a-core-system-design.md` and
`docs/notes-deferred-features.md` §8–§11. The concrete changes:

1. **Aliases** — `markdown:add-alias` shipped as a command; both of our resolvers ignore `aliases:`.
   Folded into plan task 6.
2. **Property API** — Obsidian's entire property surface is `read`/`set`/`remove`. Task 6's scope is
   correct and should not grow.
3. **`editor:rename-heading`** — renaming a heading rewrites heading references. New to the register.
4. **`backlink:toggle-backlinks-in-document`** — in-note mentions as an alternative to the rail panel.
5. **`base:query` / `base:views`** — a saved view is a named, parameterised object, so the Q13 fenced
   block should carry a view name.
6. **`app:migrate-frontmatter`** — Obsidian ships its own frontmatter migration, which supports doing
   our typed-property work as a migration rather than a rewrite.
7. **Notion's client architecture** — an MCP host inside the desktop client is independent
   corroboration that in-client MCP is a normal shape for an agent-facing note app.

## 7. Reproducing

```bash
# Obsidian
curl -L -o obsidian.AppImage https://github.com/obsidianmd/obsidian-releases/releases/download/v1.15.1/Obsidian-1.15.1.AppImage
chmod +x obsidian.AppImage && ./obsidian.AppImage --appimage-extract   # unpack only, does not launch

# Notion (no Linux build; Electron payload is platform-independent)
curl -L -o notion-setup.exe "https://desktop-release.notion-static.com/Notion%20Setup%207.46.1.exe"
7za x -o notion-out notion-setup.exe

# REA
#   inspect_electron_fuses          path=squashfs-root/obsidian
#   analyze_javascript_application  input_path=<asar> source_paths=["app.js"] detail=summary
```

Expected digests are in §1; a mismatch means a different build, not a failed analysis.
