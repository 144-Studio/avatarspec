import { createElement } from 'react';

/** The getting started snippet, live, in three states. */
export function LiveAvatars() {
  return (
    <figure className="live" aria-labelledby="live-cap">
      <div className="live-row">
        {['idle', 'working', 'needs-you'].map((state) => (
          <div key={state} className="live-cell">
            {createElement('as-avatar', { src: '/packages/moods-states/avatar.json', name: 'scout', seed: 'scout', state, attention: 'approval', size: '96', hero: '' })}
            <span className="state-name">{state}</span>
          </div>
        ))}
      </div>
      <figcaption id="live-cap">The snippet above, live, with <code>state</code> set to three values.</figcaption>
      <script type="module" async src="/component/as-avatar.js" />
    </figure>
  );
}
