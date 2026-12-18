import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
  badge?: string;
  subtitle?: string;
}

interface CustomSelectProps {
  id?: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  icon?: ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
}

export function CustomSelect({
  id,
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  icon,
  searchable,
  searchPlaceholder = 'Search...',
  disabled = false,
  compact = false,
  className = '',
}: CustomSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showSearch = searchable ?? options.length >= 6;
  const currentOption = options.find((o) => o.value === value);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.badge ?? '').toLowerCase().includes(q) ||
        (o.subtitle ?? '').toLowerCase().includes(q),
    );
  }, [options, search]);

  function updatePosition() {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const estimatedHeight = Math.min(310, options.length * 42 + (showSearch ? 46 : 14));
    const openUpward = spaceBelow < estimatedHeight && rect.top > spaceBelow;
    const width = Math.max(rect.width, compact ? 200 : 230);
    const left = Math.min(rect.left, Math.max(8, window.innerWidth - width - 8));

    setMenuPos({
      top: openUpward ? rect.top - 6 : rect.bottom + 6,
      left,
      width,
      openUpward,
    });
  }

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const onResizeOrScroll = () => updatePosition();
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    if (showSearch) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }

    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, showSearch]);

  function handleSelect(val: string) {
    setOpen(false);
    if (val !== value) {
      onChange(val);
    }
  }

  return (
    <div className={`custom-select ${compact ? 'is-compact' : ''} ${className}`}>
      <button
        id={id}
        ref={triggerRef}
        type="button"
        className={`custom-select-trigger ${open ? 'open' : ''}`}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="custom-select-trigger-left">
          {icon && <span className="custom-select-icon">{icon}</span>}
          <span className="custom-select-value truncate">
            {currentOption ? currentOption.label : placeholder}
          </span>
          {currentOption?.badge && (
            <span className="region-code-pill">{currentOption.badge}</span>
          )}
        </span>
        <ChevronDown size={15} className={`chevron ${open ? 'rotated' : ''}`} />
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={menuRef}
            className={`custom-select-menu ${menuPos.openUpward ? 'upward' : ''}`}
            role="listbox"
            style={{
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              transform: menuPos.openUpward ? 'translateY(-100%)' : undefined,
            }}
          >
            {showSearch && (
              <div className="region-menu-search">
                <Search size={14} />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={searchPlaceholder}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            )}

            <div className="region-menu-list">
              {filtered.length === 0 ? (
                <div className="region-empty">No matching options</div>
              ) : (
                filtered.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`region-option ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleSelect(opt.value)}
                    >
                      <div className="custom-select-option-body">
                        <div className="region-option-main">
                          <span className="region-option-name">{opt.label}</span>
                          {opt.badge && (
                            <span className="region-option-code">{opt.badge}</span>
                          )}
                        </div>
                        {opt.subtitle && (
                          <div className="custom-select-option-sub">{opt.subtitle}</div>
                        )}
                      </div>
                      {isSelected && <Check size={14} className="region-check" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
