import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Loader2, Search } from 'lucide-react';

export interface AwsRegionOption {
  value: string;
  name: string;
  group: string;
}

export const AWS_REGION_OPTIONS: AwsRegionOption[] = [
  { value: 'us-east-1', name: 'US East (N. Virginia)', group: 'North America' },
  { value: 'us-east-2', name: 'US East (Ohio)', group: 'North America' },
  { value: 'us-west-1', name: 'US West (N. California)', group: 'North America' },
  { value: 'us-west-2', name: 'US West (Oregon)', group: 'North America' },
  { value: 'ca-central-1', name: 'Canada (Central)', group: 'North America' },
  { value: 'ap-south-1', name: 'Asia Pacific (Mumbai)', group: 'Asia Pacific' },
  { value: 'ap-south-2', name: 'Asia Pacific (Hyderabad)', group: 'Asia Pacific' },
  { value: 'ap-southeast-1', name: 'Asia Pacific (Singapore)', group: 'Asia Pacific' },
  { value: 'ap-southeast-2', name: 'Asia Pacific (Sydney)', group: 'Asia Pacific' },
  { value: 'ap-northeast-1', name: 'Asia Pacific (Tokyo)', group: 'Asia Pacific' },
  { value: 'ap-northeast-2', name: 'Asia Pacific (Seoul)', group: 'Asia Pacific' },
  { value: 'eu-west-1', name: 'Europe (Ireland)', group: 'Europe' },
  { value: 'eu-west-2', name: 'Europe (London)', group: 'Europe' },
  { value: 'eu-central-1', name: 'Europe (Frankfurt)', group: 'Europe' },
  { value: 'eu-north-1', name: 'Europe (Stockholm)', group: 'Europe' },
  { value: 'sa-east-1', name: 'South America (São Paulo)', group: 'South America' },
];

interface RegionDropdownProps {
  value: string;
  onChange: (region: string) => void | Promise<void>;
  disabled?: boolean;
  variant?: 'topbar' | 'form';
}

export function RegionDropdown({
  value,
  onChange,
  disabled = false,
  variant = 'topbar',
}: RegionDropdownProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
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
  }, []);

  useEffect(() => {
    if (open) {
      setSearch('');
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  const currentOption = AWS_REGION_OPTIONS.find((r) => r.value === value);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return AWS_REGION_OPTIONS;
    return AWS_REGION_OPTIONS.filter(
      (r) =>
        r.value.toLowerCase().includes(q) ||
        r.name.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q),
    );
  }, [search]);

  const trimmedSearch = search.trim().toLowerCase();
  const canUseCustom =
    trimmedSearch.length >= 4 &&
    /^[a-z0-9-]+$/.test(trimmedSearch) &&
    !AWS_REGION_OPTIONS.some((r) => r.value === trimmedSearch);

  function selectRegion(regionCode: string) {
    setOpen(false);
    if (regionCode !== value) {
      onChange(regionCode);
    }
  }

  const shortLocation = currentOption
    ? currentOption.name.replace(/^.*\((.*)\)$/, '$1')
    : 'Custom';

  return (
    <div
      ref={containerRef}
      className={`region-dropdown ${variant === 'form' ? 'variant-form' : 'variant-topbar'}`}
    >
      <button
        type="button"
        className={`region-trigger ${open ? 'open' : ''}`}
        onClick={() => !disabled && setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="region-trigger-left">
          {disabled ? (
            <Loader2 size={15} className="spin text-amber" />
          ) : (
            <Globe size={15} className="text-amber" />
          )}
          {variant === 'topbar' ? (
            <span className="region-trigger-text">
              <strong>{shortLocation}</strong>
              <span className="region-code-pill">{value}</span>
            </span>
          ) : (
            <span className="region-trigger-text">
              <span>{currentOption ? currentOption.name : value}</span>
              <span className="region-code-pill">{value}</span>
            </span>
          )}
        </span>
        <ChevronDown size={15} className={`chevron ${open ? 'rotated' : ''}`} />
      </button>

      {open && (
        <div className="region-menu" role="listbox" aria-label="AWS Regions">
          <div className="region-menu-search">
            <Search size={14} />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search region or type code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="region-menu-list">
            {filtered.length === 0 && !canUseCustom ? (
              <div className="region-empty">No matching AWS regions</div>
            ) : (
              filtered.map((region) => {
                const isSelected = region.value === value;
                return (
                  <button
                    key={region.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`region-option ${isSelected ? 'selected' : ''}`}
                    onClick={() => selectRegion(region.value)}
                  >
                    <div className="region-option-main">
                      <span className="region-option-name">{region.name}</span>
                      <span className="region-option-code">{region.value}</span>
                    </div>
                    {isSelected && <Check size={15} className="region-check" />}
                  </button>
                );
              })
            )}

            {canUseCustom && (
              <button
                type="button"
                className="region-option custom"
                onClick={() => selectRegion(trimmedSearch)}
              >
                <div className="region-option-main">
                  <span className="region-option-name">
                    Use custom region <strong>{trimmedSearch}</strong>
                  </span>
                  <span className="region-option-code">{trimmedSearch}</span>
                </div>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
