import { useMemo } from 'react';
import { localizeGraphTerm } from './graph-terms';
import { useIntl } from 'react-intl';
import type { RepositoryMessage } from './messages';

type MessageValues = Record<string, string | number>;

export function useRepositoryIntl() {
  const intl = useIntl();
  return useMemo(
    () => ({
      intl,
      term: (label: string) => localizeGraphTerm(label, intl.locale),
      t: (id: RepositoryMessage, values?: MessageValues) => intl.formatMessage({ id }, values),
    }),
    [intl],
  );
}
