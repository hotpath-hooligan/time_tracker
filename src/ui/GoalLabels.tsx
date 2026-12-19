import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { labelPath } from '../features/statistics/paths';
import { goalLabelIds } from '../domain/goals';
import type { Goal } from '../domain/types';
import type { Labels } from './common';

/** A goal's labels, each with its color. With `link`, each opens its page (FR-9.10). */
export function GoalLabels({ goal, labels, link = false }: { goal: Goal; labels: Labels; link?: boolean }) {
  return (
    <span className="goal-labels">
      {goalLabelIds(goal).map((id) => {
        const label = labels.byId.get(id);
        const style = { '--c': label?.color } as CSSProperties;
        const face = (
          <>
            <span className="label-dot" aria-hidden />
            {label?.name ?? 'Unknown label'}
          </>
        );
        return link && label ? (
          <Link key={id} to={labelPath(id)} style={style}>
            {face}
          </Link>
        ) : (
          <span key={id} style={style}>
            {face}
          </span>
        );
      })}
    </span>
  );
}
