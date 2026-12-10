'use client';

import type { Icon as PhosphorIcon, IconWeight } from '@phosphor-icons/react';
import {
  Airplane,
  Article,
  Bank,
  Barbell,
  BookOpenText,
  Brain,
  Briefcase,
  Calculator,
  CalendarBlank,
  Camera,
  CaretUpDown,
  Code,
  Flask,
  ForkKnife,
  GlobeHemisphereWest,
  GraduationCap,
  Heart,
  Laptop,
  Leaf,
  Lightbulb,
  MusicNotes,
  Palette,
  PencilLine,
  User,
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsClockwise,
  ArrowsOutLineHorizontal,
  ArrowUUpLeft,
  ArrowUUpRight,
  Book,
  BookmarkSimple,
  CaretDown,
  CheckCircle,
  File,
  FunnelSimple,
  Infinity as InfinityGlyph,
  List as ListGlyph,
  ListBullets,
  Notebook as NotebookGlyph,
  PencilSimple,
  Question,
  Scan,
  Scribble,
  SquaresFour,
  UploadSimple,
  CaretLeft,
  CaretRight,
  Check,
  CheckSquare,
  ClipboardText,
  Clock,
  CloudCheck,
  CloudSlash,
  Copy,
  CornersIn,
  CornersOut,
  Crop,
  DotsThree,
  DownloadSimple,
  Eraser,
  Export,
  FilePdf,
  Folder,
  GearSix,
  Hand,
  Highlighter,
  Image,
  Info,
  Lasso,
  LockSimple,
  LockSimpleOpen,
  MagnifyingGlass,
  Notepad,
  PenNib,
  Plus,
  Ruler,
  Scissors,
  Shapes,
  SidebarSimple,
  Sparkle,
  Star,
  Tag,
  TextT,
  Trash,
  Tray,
  X,
} from '@phosphor-icons/react';
import { useSettings, type Design } from '@/lib/settings';
import type { Glyph } from '@/lib/glyphs';

type Props = {
  size?: number;
  className?: string;
  /** Solid version (e.g. a favorite star). */
  filled?: boolean;
  /** Soft tinted fill under the outline, for notebook pictures. */
  painted?: boolean;
};

/** Each design draws icons in its own weight. */
const WEIGHT: Record<Design, IconWeight> = {
  classic: 'regular',
  paper: 'light',
  minimal: 'thin',
  vivid: 'duotone',
};

/**
 * `line`: a glyph made only of strokes (plus, carets, dots...). Duotone would put a stray tinted box
 * or blob behind it, so it is drawn as a plain outline in the Vivid design.
 */
const icon = (Glyph: PhosphorIcon, line = false) =>
  function Icon({ size = 20, className, filled, painted }: Props) {
    const { design } = useSettings();
    // Hairline icons get hard to see when small.
    let weight = WEIGHT[design] ?? 'regular';
    if (weight === 'thin' && size < 18) weight = 'light';
    if (weight === 'duotone' && line) weight = 'regular';
    return <Glyph size={size} className={className} weight={filled ? 'fill' : painted ? 'duotone' : weight} aria-hidden />;
  };

export const BackIcon = icon(CaretLeft, true);
export const UndoIcon = icon(ArrowUUpLeft);
export const RedoIcon = icon(ArrowUUpRight);
export const PenIcon = icon(PenNib);
export const HighlighterIcon = icon(Highlighter);
export const EraserIcon = icon(Eraser);
export const LassoIcon = icon(Lasso);
export const TextIcon = icon(TextT, true);
export const ImageIcon = icon(Image);
export const MoreIcon = icon(DotsThree, true);
export const SidebarIcon = icon(SidebarSimple);
export const FocusIcon = icon(CornersOut, true);
export const UnfocusIcon = icon(CornersIn, true);
export const PlusIcon = icon(Plus, true);
export const TrashIcon = icon(Trash);
export const CopyIcon = icon(Copy);
export const StarIcon = icon(Star);
export const DownloadIcon = icon(DownloadSimple, true);
export const FileImportIcon = icon(FilePdf);
export const PaperIcon = icon(Notepad);
export const SearchIcon = icon(MagnifyingGlass);
export const SettingsIcon = icon(GearSix);
export const CloseIcon = icon(X, true);
export const FitIcon = icon(ArrowsOutLineHorizontal, true);
export const HandIcon = icon(Hand);
export const BookIcon = icon(Book);
export const CheckIcon = icon(Check, true);
export const FolderIcon = icon(Folder);
export const TagIcon = icon(Tag);
export const CloudIcon = icon(CloudCheck);
export const CloudOffIcon = icon(CloudSlash);
export const SyncIcon = icon(ArrowsClockwise);
export const ShareIcon = icon(Export);
export const SparkleIcon = icon(Sparkle);
export const RulerIcon = icon(Ruler);
export const LockIcon = icon(LockSimple);
export const UnlockIcon = icon(LockSimpleOpen);
export const ShapesIcon = icon(Shapes);
export const CutIcon = icon(Scissors);
export const PasteIcon = icon(ClipboardText);
export const CropIcon = icon(Crop);
export const RotateIcon = icon(ArrowClockwise);
export const InfoIcon = icon(Info);
export const RestoreIcon = icon(ArrowCounterClockwise);
export const ClockIcon = icon(Clock);
export const InboxIcon = icon(Tray);
export const ChevronIcon = icon(CaretRight, true);
export const SelectIcon = icon(CheckSquare);
export const SectionIcon = icon(BookmarkSimple);
export const CaretDownIcon = icon(CaretDown, true);
export const SyncedIcon = icon(CheckCircle);
export const FileIcon = icon(File);
export const FilterIcon = icon(FunnelSimple);
export const CanvasIcon = icon(InfinityGlyph);
export const ListIcon = icon(ListBullets, true);
export const MenuIcon = icon(ListGlyph, true);
export const GridIcon = icon(SquaresFour);
export const NotebookIcon = icon(NotebookGlyph);
export const PencilIcon = icon(PencilSimple);
export const HelpIcon = icon(Question);
export const ScanIcon = icon(Scan);
export const HandwriteIcon = icon(Scribble, true);
export const UploadIcon = icon(UploadSimple, true);
export const CalendarIcon = icon(CalendarBlank);
export const SortIcon = icon(CaretUpDown, true);

/** Pictures for notebook covers and subject chips (see lib/glyphs). */
export const GLYPH_ICONS: Record<Glyph, ReturnType<typeof icon>> = {
  notes: icon(Article),
  list: icon(ListBullets),
  book: icon(BookOpenText),
  brain: icon(Brain),
  laptop: icon(Laptop),
  leaf: icon(Leaf),
  bulb: icon(Lightbulb),
  pencil: icon(PencilLine),
  briefcase: icon(Briefcase),
  cap: icon(GraduationCap),
  bank: icon(Bank),
  plane: icon(Airplane),
  code: icon(Code),
  calc: icon(Calculator),
  flask: icon(Flask),
  globe: icon(GlobeHemisphereWest),
  heart: icon(Heart),
  user: icon(User),
  music: icon(MusicNotes),
  palette: icon(Palette),
  food: icon(ForkKnife),
  fitness: icon(Barbell),
  camera: icon(Camera),
};
