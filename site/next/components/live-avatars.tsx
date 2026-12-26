import { createElement } from 'react';

/** The getting started snippet, live, in three states. */
export function LiveAvatars() {
  return (
    <figure aria-labelledby="live-cap">
      <div className="flex flex-wrap gap-6">
        {['idle', 'working', 'needs-you'].map((state) => (
          <div key={state} className="text-center">
            {createElement('as-avatar', { src: '/packages/moods-states/avatar.json', name: 'scout', seed: 'scout', state, attention: 'approval', size: '96', hero: '' })}
            <span className="block text-sm">{state}</span>
          </div>
        ))}
      </div>
      <figcaption id="live-cap">The snippet above, live, with <code>state</code> set to three values.</figcaption>
      <script type="module" async src="/component/as-avatar.js" />
    </figure>
  );
}
