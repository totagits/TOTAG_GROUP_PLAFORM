import { useState, type ImgHTMLAttributes } from "react";

export function localMediaSource(src: unknown): string | undefined {
  if (typeof src !== "string" || !/^\/images\/[a-zA-Z0-9_./()-]+$/.test(src) || src.split("/").includes("..")) return undefined;
  return src;
}

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "srcSet"> & { src?: string | null };

// No external requests, misleading substitute photograph, or repeated error retry.
export default function LocalMediaImage({ src, alt, className, style, onError, ...props }: Props) {
  const local = localMediaSource(src);
  const [failed, setFailed] = useState<string | undefined>();
  if (!local || failed === local) {
    return <div role="img" aria-label="Photograph unavailable" style={style}
      className={`${className ?? ""} flex items-center justify-center bg-slate-900 text-slate-200 text-center text-xs p-3`}>
      Photograph unavailable
    </div>;
  }
  return <img {...props} src={local} alt={alt ?? ""} className={className} style={style}
    onError={event => { setFailed(local); onError?.(event); }} />;
}
