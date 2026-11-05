import { CircleMarker, MapContainer, TileLayer } from "react-leaflet";
import "leaflet/dist/leaflet.css";

interface Point { lat: number; lng: number }
export function ChecklistMap({ start, end }: { start?: Point; end?: Point }) {
  const points = [start, end].filter((point): point is Point => point !== undefined);
  if (points.length === 0) return <div className="flex h-72 items-center justify-center rounded-lg border bg-muted text-sm text-muted-foreground">Esta vistoria não possui geolocalização registrada.</div>;
  const center = points[0];
  if (!center) return null;
  return <div className="h-72 overflow-hidden rounded-lg border" aria-label="Mapa do início e fim da vistoria"><MapContainer center={[center.lat, center.lng]} zoom={15} scrollWheelZoom={false} className="h-full w-full"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />{start ? <CircleMarker center={[start.lat, start.lng]} radius={9} pathOptions={{ color: "var(--status-ok)", fillColor: "var(--status-ok)", fillOpacity: 0.7 }} /> : null}{end ? <CircleMarker center={[end.lat, end.lng]} radius={9} pathOptions={{ color: "var(--primary)", fillColor: "var(--primary)", fillOpacity: 0.7 }} /> : null}</MapContainer></div>;
}
