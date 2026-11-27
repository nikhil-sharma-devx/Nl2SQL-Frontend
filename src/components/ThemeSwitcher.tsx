import { Check, ChevronsUpDown } from 'lucide-react';
import { useTheme, type ThemeMeta } from '../context/ThemeContext';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';

/** Split circle: the theme's background on one half, its accent on the other. */
const Swatch = ({ meta }: { meta: ThemeMeta }) => (
  <span
    className="h-4 w-4 shrink-0 rounded-full ring-1 ring-inset ring-[color-mix(in_srgb,var(--foreground)_18%,transparent)]"
    style={{ background: `linear-gradient(135deg, ${meta.swatch[0]} 50%, ${meta.swatch[1]} 50%)` }}
    aria-hidden="true"
  />
);

const ThemeSwitcher = () => {
  const { theme, setTheme, themes } = useTheme();
  const active = themes.find((t) => t.id === theme) ?? themes[0];

  return (
    <DropdownMenu className="w-full">
      <DropdownMenuTrigger className="flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
        <Swatch meta={active} />
        <span className="flex-1">
          Theme: <span className="text-foreground">{active.label}</span>
        </span>
        <ChevronsUpDown className="h-3.5 w-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        {themes.map((t) => (
          <DropdownMenuItem key={t.id} onClick={() => setTheme(t.id)}>
            <span className="flex items-center gap-2.5">
              <Swatch meta={t} />
              <span className="flex flex-col">
                <span className="text-[13px] text-foreground">{t.label}</span>
                <span className="text-xs text-muted-foreground">{t.hint}</span>
              </span>
            </span>
            {theme === t.id && <Check className="h-4 w-4 text-foreground" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default ThemeSwitcher;
