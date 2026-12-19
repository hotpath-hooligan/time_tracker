import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { redoDepth, undoDepth } from '@tiptap/pm/history';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { repos } from '../../db/repositories';
import { MAX_DESCRIPTION_LENGTH, type TodoItem } from '../../domain/types';
import { errorMessage } from '../../ui/common';
import { BulletListIcon, CodeIcon, LinkIcon, NumberedListIcon, RedoIcon, UndoIcon } from '../../ui/icons';
import { Modal } from '../../ui/Modal';
import { useAutosave } from '../../ui/useAutosave';
import { useKeyboardHeight } from '../../ui/useKeyboardHeight';

const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    // A tap on a link places the cursor, so its text can be edited. The toolbar offers to open it.
    link: { openOnClick: false, defaultProtocol: 'https' },
  }),
  Placeholder.configure({ placeholder: 'Add a description' }),
  CharacterCount.configure({ limit: MAX_DESCRIPTION_LENGTH }),
];
/** Keeps runs of spaces as typed. */
const PARSE_OPTIONS = { preserveWhitespace: true } as const;
const EDITOR_PROPS = {
  attributes: { class: 'rich-text', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Description' },
  // Keep the line being typed clear of the toolbar.
  scrollThreshold: { top: 64, right: 0, bottom: 72, left: 0 },
  scrollMargin: { top: 64, right: 0, bottom: 72, left: 0 },
};
/** Show how much room is left only once it starts to matter. */
const SHOW_COUNT_FROM = MAX_DESCRIPTION_LENGTH * 0.9;

const hasTouchKeyboard = () => window.matchMedia('(pointer: coarse)').matches;

/**
 * FR-12.6: an item's description, with formatting. Saves itself. Default export for React.lazy.
 * The stored HTML is only ever read by the editor, which keeps the formatting it knows and drops
 * everything else (scripts, styles, event handlers).
 */
export default function DescriptionEditor({ item, onError }: { item: TodoItem; onError: (message: string | null) => void }) {
  const stored = item.description ?? '';
  /** The stored text the editor's content came from or was last saved as. */
  const known = useRef(stored);
  const saving = useRef(0);
  const [focused, setFocused] = useState(false);

  const { change, flush, isPending } = useAutosave(async (html: string) => {
    saving.current++;
    try {
      await repos.todos.setDescription(item.id, html || null);
      known.current = html;
      onError(null);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      saving.current--;
    }
  });

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: stored,
    parseOptions: PARSE_OPTIONS,
    editorProps: EDITOR_PROPS,
    onUpdate: ({ editor }) => change(editor.isEmpty ? '' : editor.getHTML()),
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false);
      flush();
    },
  });

  // An edit from another device replaces what is shown, unless there are changes here still to
  // save: those are later, so they win.
  useEffect(() => {
    if (stored === known.current || saving.current > 0 || isPending()) return;
    known.current = stored;
    // Not something typed here, so undo leaves it alone.
    editor
      .chain()
      .setMeta('addToHistory', false)
      .setContent(stored, { emitUpdate: false, parseOptions: PARSE_OPTIONS })
      .run();
  }, [stored, editor, isPending]);

  return <EditorFrame editor={editor} focused={focused} />;
}

/**
 * FR-12.6: the description of an item still being added, in a box under its text. Gives
 * `onChange` the editor's HTML, or '' when empty; it must stay the same function (a state setter).
 * Mount it again, with a new key, to start the next one empty.
 */
export function DraftDescription({ onChange }: { onChange: (html: string) => void }) {
  const [focused, setFocused] = useState(false);
  const editor = useEditor({
    extensions: EXTENSIONS,
    parseOptions: PARSE_OPTIONS,
    editorProps: EDITOR_PROPS,
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? '' : editor.getHTML()),
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
  });
  return <EditorFrame editor={editor} focused={focused} compact />;
}

/**
 * The editor with its toolbar, character count and link dialog. With a touch keyboard, the
 * toolbar sits on top of it while typing. Otherwise an item's page keeps it above the text, and
 * the compact box shows it under the text while typing.
 */
function EditorFrame({ editor, focused, compact = false }: { editor: Editor; focused: boolean; compact?: boolean }) {
  const [linking, setLinking] = useState(false);
  const [touch] = useState(hasTouchKeyboard);
  const length = useEditorState({
    editor,
    // While mounting, this can briefly be given an editor that was already discarded and is empty.
    selector: ({ editor }) => editor.storage.characterCount?.characters() ?? 0,
  });
  const toolbar = (focused || linking || (!touch && !compact)) && (
    <Toolbar editor={editor} docked={touch} onLink={() => setLinking(true)} />
  );

  return (
    <div className={compact ? 'description compact' : 'description'}>
      {!compact && toolbar}
      <EditorContent editor={editor} />
      {compact && toolbar}
      {length >= SHOW_COUNT_FROM && (
        <p className="muted small" role="status">
          {length.toLocaleString()} of {MAX_DESCRIPTION_LENGTH.toLocaleString()} characters
        </p>
      )}
      {linking && <LinkForm editor={editor} onClose={() => setLinking(false)} />}
    </div>
  );
}

function Toolbar({ editor, docked, onLink }: { editor: Editor; docked: boolean; onLink: () => void }) {
  const keyboard = useKeyboardHeight(docked);
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      canUndo: undoDepth(editor.state) > 0,
      canRedo: redoDepth(editor.state) > 0,
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      strike: editor.isActive('strike'),
      heading: editor.isActive('heading'),
      bullets: editor.isActive('bulletList'),
      numbers: editor.isActive('orderedList'),
      code: editor.isActive('codeBlock'),
      href: editor.getAttributes('link').href as string | undefined,
    }),
  });
  const run = () => editor.chain().focus();

  const button = (label: string, pressed: boolean, onClick: () => void, face: ReactNode) => (
    <button type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      {face}
    </button>
  );
  // Not `disabled`: pressing a disabled button takes the focus, which would close the keyboard.
  const step = (label: string, enabled: boolean, onClick: () => void, face: ReactNode) => (
    <button type="button" aria-label={label} title={label} aria-disabled={!enabled} onClick={enabled ? onClick : undefined}>
      {face}
    </button>
  );

  return (
    <div
      className={`editor-toolbar${docked ? ' docked' : ''}`}
      style={docked ? { bottom: keyboard } : undefined}
      // Pressing a button must not take the focus, which would close the keyboard.
      onMouseDown={(e) => e.preventDefault()}
    >
      {on.href && (
        <a className="editor-link" href={on.href} target="_blank" rel="noopener noreferrer nofollow">
          Open {on.href.replace(/^https?:\/\//, '')}
        </a>
      )}
      <div className="editor-buttons" role="toolbar" aria-label="Formatting">
        {step('Undo', on.canUndo, () => run().undo().run(), <UndoIcon />)}
        {step('Redo', on.canRedo, () => run().redo().run(), <RedoIcon />)}
        {button('Bold', on.bold, () => run().toggleBold().run(), <b>B</b>)}
        {button('Italic', on.italic, () => run().toggleItalic().run(), <i>I</i>)}
        {button('Strikethrough', on.strike, () => run().toggleStrike().run(), <s>S</s>)}
        {button('Heading', on.heading, () => (on.heading ? run().setParagraph() : run().setHeading({ level: 2 })).run(), <b>H</b>)}
        {button('Bullet list', on.bullets, () => run().toggleBulletList().run(), <BulletListIcon />)}
        {button('Numbered list', on.numbers, () => run().toggleOrderedList().run(), <NumberedListIcon />)}
        {button('Code block', on.code, () => run().toggleCodeBlock().run(), <CodeIcon />)}
        {button('Link', on.href !== undefined, onLink, <LinkIcon />)}
        {docked && (
          <button type="button" className="editor-done" onClick={() => editor.commands.blur()}>
            Done
          </button>
        )}
      </div>
    </div>
  );
}

/** Adds a link to the selected text, or changes or removes the one at the cursor. */
function LinkForm({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [current] = useState(() => editor.getAttributes('link').href as string | undefined);
  const [url, setUrl] = useState(current ?? '');
  const [error, setError] = useState<string | null>(null);

  function close() {
    onClose();
    // After the dialog has closed and given the focus back.
    setTimeout(() => editor.commands.focus());
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const href = withProtocol(url.trim());
    const chain = editor.chain().extendMarkRange('link');
    const ok =
      href !== null &&
      (current === undefined && editor.state.selection.empty
        ? chain.insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href } }] }).run()
        : chain.setLink({ href }).run());
    if (ok) close();
    else setError('Not a valid link');
  }

  return (
    <Modal title={current ? 'Edit link' : 'Add link'} onClose={close}>
      <form className="form" onSubmit={submit} noValidate>
        <label>
          Web address
          <input autoFocus type="url" inputMode="url" autoCapitalize="off" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          {current && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                editor.chain().extendMarkRange('link').unsetLink().run();
                close();
              }}
            >
              Remove
            </button>
          )}
          <span className="spacer" />
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!url.trim()}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** "leetcode.com/x" -> "https://leetcode.com/x". null if it can't be a web or email address. */
function withProtocol(input: string): string | null {
  const href = /^(https?:\/\/|mailto:)/i.test(input) ? input : `https://${input}`;
  try {
    const { protocol, hostname } = new URL(href);
    return protocol === 'mailto:' || hostname.includes('.') || hostname === 'localhost' ? href : null;
  } catch {
    return null;
  }
}
