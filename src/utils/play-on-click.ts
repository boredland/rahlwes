/**
 * Pictures that stand side by side in a row move only when clicked or tapped: five drawings all
 * moving with the scroll were too much at once. `playing` starts the CSS animations of the parts and
 * goes again when the last one has ended, so the next click starts from rest.
 *
 * No button and no focus: the movement is decoration and says nothing the picture does not.
 */
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  for (const picture of document.querySelectorAll<HTMLElement>('.on-click')) {
    picture.addEventListener('click', async () => {
      if (picture.classList.contains('playing')) return
      picture.classList.add('playing')
      await Promise.allSettled(picture.getAnimations({ subtree: true }).map((a) => a.finished))
      picture.classList.remove('playing')
    })
  }
}
