import qrcode from 'qrcode-generator';
import { useMemo } from 'react';

/** QR Code em SVG puro (nítido em qualquer tamanho e na impressão), com a margem branca padrão de 4 módulos. */
export function QrCode({ value, className = '', title }: { value: string; className?: string; title?: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
    return { size: n + 8, path: d };
  }, [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} role="img" aria-label={title ?? `QR Code para ${value}`} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#0b1322" />
    </svg>
  );
}
