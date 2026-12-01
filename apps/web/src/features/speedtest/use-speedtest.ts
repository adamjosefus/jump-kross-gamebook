import * as React from 'react';

import { controller, type State } from './controller';

/** The measurement's state, and the actions on it. Reads what the phone kept when first used. */
export const useSpeedtest = (): State & typeof controller => {
  const state = React.useSyncExternalStore(controller.subscribe, controller.getState);
  React.useEffect(() => {
    void controller.load();
  }, []);
  return { ...controller, ...state };
};
