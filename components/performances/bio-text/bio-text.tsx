import { splitItalics } from '@/lib/bio-text';

interface BioTextProps {
  text: string;
  /** Should keep line breaks, with `white-space: pre-line`, since each paragraph is on its own line */
  className?: string;
}

/** A saved bio, with the stretches wrapped in asterisks shown in italics */
export function BioText({ text, className }: BioTextProps) {
  return (
    <p className={className}>
      {splitItalics(text).map(({ text: segment, italic }, i) =>
        italic ? <em key={i}>{segment}</em> : segment,
      )}
    </p>
  );
}
