import type { MemberMentionSuggestion } from '../types/memberMention';

const shellClass =
  'min-w-[200px] max-w-sm max-h-52 overflow-y-auto py-1 rounded-lg border border-border bg-background shadow-lg';

export function MemberMentionMenu({
  top,
  left,
  options,
  onPick,
  placement = 'fixed',
  loading,
  activeIndex = 0,
}: {
  top?: number;
  left?: number;
  options: MemberMentionSuggestion[];
  onPick: (member: MemberMentionSuggestion) => void;
  placement?: 'fixed' | 'inline';
  loading?: boolean;
  activeIndex?: number;
}) {
  const positionClass = placement === 'inline' ? 'w-full z-[210]' : 'fixed z-[300]';

  return (
    <div
      className={`${positionClass} ${shellClass}`}
      style={placement === 'fixed' ? { top, left } : undefined}
      data-member-mention-menu
      onMouseDown={(e) => e.preventDefault()}
    >
      {loading ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Loading members…</p>
      ) : options.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">No matching members</p>
      ) : (
        options.map((member, index) => (
          <button
            key={member.userId}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(member);
            }}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm cursor-pointer truncate ${
              index === activeIndex ? 'bg-primary/15 text-primary' : 'hover:bg-muted'
            }`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
              {member.label.slice(0, 1).toUpperCase()}
            </span>
            <span className="truncate">{member.label}</span>
          </button>
        ))
      )}
    </div>
  );
}