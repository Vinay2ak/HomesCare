import { Plus } from "lucide-react";

interface SentencesProps {
  sentences: string[];
  /** The text so far: a sentence that is already in it is not offered again. */
  text: string;
  onAdd: (sentence: string) => void;
}

/** Ready-made sentences, added with one click and then free to change. */
export function Sentences({ sentences, text, onAdd }: SentencesProps) {
  const open = sentences.filter((sentence) => !text.includes(sentence));
  if (open.length === 0) return null;
  return (
    <ul className="mt-2 grid gap-1.5">
      {open.map((sentence) => (
        <li key={sentence}>
          <button
            type="button"
            onClick={() => onAdd(sentence)}
            className="flex w-full items-start gap-2 rounded-lg bg-secondary px-3 py-2 text-left text-sm leading-5 transition-colors hover:bg-input/60"
          >
            <Plus aria-label="Add" className="mt-0.5 size-4 shrink-0" />
            {sentence}
          </button>
        </li>
      ))}
    </ul>
  );
}
