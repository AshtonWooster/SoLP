// How many copies of one Passive are slotted (shared/passiveStacks.ts), shown beside its name when more than one.
export function StackCount({ count }: { count: number }) {
  if (count < 2) return null;
  return (
    <span className="stack-count" title={`${count} stacks`} aria-label={`${count} stacks`}>
      ×{count}
    </span>
  );
}
