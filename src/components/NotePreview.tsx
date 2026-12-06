/** Deliberately plain React text. Never interpret HTML, links or plugin syntax. */
export function NotePreview({ content }: { content: string }) {
  return (
    <div className="note-preview" data-testid="note-preview">
      {content
        .split("\n")
        .map((line, i) =>
          line.startsWith("# ") ? (
            <h1 key={i}>{line.slice(2)}</h1>
          ) : line.startsWith("## ") ? (
            <h2 key={i}>{line.slice(3)}</h2>
          ) : (
            <p key={i}>{line || "\u00a0"}</p>
          ),
        )}
    </div>
  );
}
