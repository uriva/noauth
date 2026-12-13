export function ExplainerVideoCard() {
  return (
    <div className="mt-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-[#0a0a0a] overflow-hidden animate-fade-in">
      <video
        src="/explainer.mp4"
        poster="/explainer-poster.jpg"
        controls
        autoPlay
        playsInline
        preload="metadata"
        className="w-full aspect-video block bg-black"
      />
    </div>
  );
}
