// The icons an app's manifest can name (shared/protocol.ts ICONS); anything else gets the plain app icon.
import {
  BookOpen,
  Bot,
  Box,
  Calendar,
  Camera,
  ChartColumn,
  Clock,
  Code,
  FileText,
  Folder,
  Globe,
  Heart,
  House,
  Image,
  Mail,
  MapPinned,
  Music,
  ShoppingCart,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  map: MapPinned,
  mail: Mail,
  wallet: Wallet,
  file: FileText,
  folder: Folder,
  calendar: Calendar,
  image: Image,
  music: Music,
  book: BookOpen,
  chart: ChartColumn,
  home: House,
  cart: ShoppingCart,
  heart: Heart,
  code: Code,
  bot: Bot,
  globe: Globe,
  camera: Camera,
  clock: Clock,
  users: Users,
  box: Box,
};

export function AppIcon({ name }: { name?: string }) {
  const Icon = ICONS[name || ""] || Box;
  return <Icon />;
}
