// The studio's one motion moment: a view's content rises in when the view opens.
// Short and eased, and skipped entirely when the system asks for reduced motion.
import { gsap } from 'gsap';

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function revealView(column: HTMLElement | undefined) {
  if (!column || reduced()) return;
  const blocks = Array.from(column.children).filter((el) => !el.classList.contains('view-heading')) as HTMLElement[];
  const cards = Array.from(column.querySelectorAll<HTMLElement>('.section-grid > *, .reference-grid > *')).slice(0, 18);
  gsap.killTweensOf([...blocks, ...cards]);
  gsap.from(blocks, { autoAlpha: 0, y: 10, duration: 0.5, ease: 'expo.out', stagger: 0.05, clearProps: 'transform,opacity,visibility' });
  if (cards.length) gsap.from(cards, { autoAlpha: 0, y: 8, duration: 0.45, ease: 'expo.out', stagger: 0.025, delay: 0.08, clearProps: 'transform,opacity,visibility' });
}
