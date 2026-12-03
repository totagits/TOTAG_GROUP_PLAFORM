import { useState, useEffect } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";

export interface SubsidiarySlide {
  url: string;
  caption?: string;
}

export interface SubsidiaryHeroProps {
  badge: string;
  titlePrefix?: string;
  titleHighlight: string;
  titleSuffix?: string;
  subtitle: string;
  slides: SubsidiarySlide[];
  primaryAction?: {
    label: string;
    onClick?: () => void;
    href?: string;
    icon?: React.ElementType;
  };
  secondaryAction?: {
    label: string;
    onClick?: () => void;
    href?: string;
    icon?: React.ElementType;
  };
  stats?: Array<{
    label: string;
    value: string;
    verified?: boolean;
  }>;
}

export default function SubsidiaryHeroCarousel({
  badge,
  titlePrefix = "TOTAG ",
  titleHighlight,
  titleSuffix = "",
  subtitle,
  slides,
  primaryAction,
  secondaryAction,
  stats
}: SubsidiaryHeroProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [decoded, setDecoded] = useState<{ current?: string; previous?: string }>({});
  const [retryGeneration, setRetryGeneration] = useState(0);
  const reducedMotion = useReducedMotion();
  // Only local public assets are eligible for the hero. No remote fallback.
  const availableSlides = slides.filter(slide => /^\/images\/[a-zA-Z0-9_./()-]+$/.test(slide.url) && !slide.url.split("/").includes("..") && !failedImages.has(slide.url));
  const count = availableSlides.length;
  const activeIndex = count ? currentIndex % count : 0;
  const currentSlide = availableSlides[activeIndex];
  const imageLoaded = !!currentSlide && decoded.current === currentSlide.url;
  const previousPhoto = currentSlide && !reducedMotion && count > 1
    ? (imageLoaded ? decoded.previous : decoded.current)
    : undefined;
  const approvedStats = stats?.filter(stat => stat.verified === true) ?? [];

  useEffect(() => {
    if (!playing || hovered || reducedMotion || count <= 1 || !imageLoaded) return;
    const timer = window.setTimeout(() => setCurrentIndex(prev => (prev + 1) % count), 3000);
    return () => window.clearTimeout(timer);
  }, [playing, hovered, reducedMotion, count, activeIndex, imageLoaded, currentSlide?.url]);

  const selectSlide = (index: number) => {
    setPlaying(false);
    if (count > 0) setCurrentIndex((index + count) % count);
  };

  const renderAction = (action: NonNullable<SubsidiaryHeroProps["primaryAction"]>, className: string) => {
    const content = <>{action.icon && <action.icon className="w-4 h-4" aria-hidden="true" />}<span className="whitespace-normal">{action.label}</span></>;
    if (action.onClick) return <Button type="button" size="lg" onClick={action.onClick} className={className}>{content}</Button>;
    if (action.href && /^(?:\/(?!\/)|#)/.test(action.href)) return <Button asChild size="lg" className={className}><a href={action.href}>{content}</a></Button>;
    return null;
  };

  return (
    <div className="pt-24 sm:pt-28 pb-4 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
      <div role="region" aria-label={titleHighlight + " hero"} aria-roledescription="carousel" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)} onFocusCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPlaying(false); }} className="relative overflow-hidden rounded-3xl border border-white/10 shadow-2xl bg-slate-950 bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900 text-white min-h-[380px] sm:min-h-[440px] flex flex-col justify-between">
      
      {/* Keep the last decoded photograph beneath the incoming image during delivery and dissolve. */}
      {previousPhoto && previousPhoto !== currentSlide?.url && (
        <div aria-hidden="true" data-carousel-outgoing="true" className="absolute inset-0 z-0 bg-cover bg-center" style={{ backgroundImage: `url("${previousPhoto}")` }} />
      )}
      {currentSlide && (
        <motion.img
          key={currentSlide.url + ':' + retryGeneration}
          src={currentSlide.url}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 z-0 w-full h-full object-cover object-center"
          initial={{ opacity: 0, scale: reducedMotion || count <= 1 ? 1 : 1.045 }}
          animate={{ opacity: imageLoaded ? 1 : 0, scale: imageLoaded ? 1 : (reducedMotion || count <= 1 ? 1 : 1.045) }}
          transition={{ opacity: { duration: reducedMotion ? 0 : 0.75, ease: "easeInOut" }, scale: { duration: reducedMotion ? 0 : 1.2, ease: "easeOut" } }}
          onLoad={() => setDecoded(previous => previous.current === currentSlide.url ? previous : { current: currentSlide.url, previous: previous.current })}
          onError={() => setFailedImages(previous => new Set(previous).add(currentSlide.url))}
        />
      )}

      {/* Dark Glass Morphic Gradient Overlay */}
      <div className="absolute inset-0 z-10 bg-gradient-to-r from-slate-950/85 via-slate-950/45 to-transparent" />

      {/* Content Container */}
      <div className="relative z-20 container mx-auto px-6 sm:px-10 py-10 sm:py-14 flex flex-col justify-center h-full">
        
        {/* Badge */}
        <div className="mb-4">
          <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-3.5 py-1 text-xs font-bold rounded-full inline-flex items-center space-x-1.5 shadow-md">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            <span>{badge}</span>
          </Badge>
        </div>

        {/* Title */}
        <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-white max-w-4xl leading-tight mb-4">
          {titlePrefix}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-sky-400 to-blue-500">
            {titleHighlight}
          </span>
          {titleSuffix}
        </h1>

        {/* Subtitle */}
        <p className="text-base sm:text-xl text-slate-300 max-w-3xl leading-relaxed font-medium mb-8">
          {subtitle}
        </p>

        {/* Action Buttons & Optional Stats */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
          {primaryAction && renderAction(primaryAction, "bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-slate-950 font-black px-7 py-3.5 rounded-2xl shadow-xl h-auto max-w-full whitespace-normal")}
          {secondaryAction && renderAction(secondaryAction, "bg-slate-900/90 hover:bg-slate-800 text-emerald-400 border border-emerald-500/40 rounded-2xl font-bold h-auto max-w-full whitespace-normal")}

          {approvedStats.length > 0 && (
            <div className="flex items-center space-x-6 sm:ml-auto pt-4 sm:pt-0">
              {approvedStats.map((st, idx) => (
                <div key={idx} className="border-l border-white/15 pl-4">
                  <div className="text-xl sm:text-2xl font-black text-emerald-400">{st.value}</div>
                  <div className="text-[11px] text-slate-400 font-semibold">{st.label}</div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>

      <div className="relative z-20 px-6 pb-6 flex flex-wrap items-center gap-3 justify-between">
        <p className="text-xs text-slate-300" aria-live={playing ? "off" : "polite"}>
          {currentSlide ? (imageLoaded ? (currentSlide.caption || "Photo " + (activeIndex + 1) + " of " + count) : "Loading photograph…") : "Photograph unavailable"}
        </p>
        {failedImages.size > 0 && (
          <button type="button" onClick={() => { setPlaying(false); setCurrentIndex(0); setFailedImages(new Set()); setDecoded({}); setRetryGeneration(value => value + 1); }} className="rounded-lg px-3 min-h-11 bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">Retry photographs</button>
        )}
        {count > 1 && (
          <div className="flex flex-wrap items-center gap-2">
            {!reducedMotion && <button type="button" onPointerDown={event => event.preventDefault()} onClick={() => setPlaying(value => !value)} className="rounded-lg px-3 min-h-11 bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400">{playing ? "Pause" : "Play"} slideshow</button>}
            <button type="button" onClick={() => selectSlide(activeIndex - 1)} aria-label="Previous photo" className="min-h-11 min-w-11 rounded-full bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400"><ChevronLeft className="w-5 h-5 mx-auto" aria-hidden="true" /></button>
            {availableSlides.map((_, index) => (
              <button key={index} type="button" onClick={() => selectSlide(index)} aria-label={"Go to slide " + (index + 1)} aria-current={activeIndex === index ? "true" : undefined} className="min-w-11 min-h-11 rounded-full focus-visible:ring-2 focus-visible:ring-emerald-400 flex items-center justify-center"><span className={activeIndex === index ? "w-5 h-2 rounded-full bg-emerald-400" : "w-2 h-2 rounded-full bg-white/50"} /></button>
            ))}
            <button type="button" onClick={() => selectSlide(activeIndex + 1)} aria-label="Next photo" className="min-h-11 min-w-11 rounded-full bg-white/10 focus-visible:ring-2 focus-visible:ring-emerald-400"><ChevronRight className="w-5 h-5 mx-auto" aria-hidden="true" /></button>
          </div>
        )}
      </div>
    </div>
    </div>
  );
}
