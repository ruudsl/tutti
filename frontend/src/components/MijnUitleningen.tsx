import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getMijnUitleningen } from '../api/loans';
import { formatDate } from '../utils/dateFormat';

/** De bladmuziek die het lid in bruikleen heeft. Staat er niets, dan ook geen kaart. */
export function MijnUitleningen() {
  const { t } = useTranslation();
  const { data: uitleningen = [] } = useQuery({ queryKey: ['mijn-uitleningen'], queryFn: getMijnUitleningen });

  if (uitleningen.length === 0) return null;

  return (
    <div className="card mt-3">
      <div className="card-header">
        <h2 className="card-title">{t('profile.uitleningen.titel')}</h2>
      </div>
      <div className="card-body">
        <ul className="list-unstyled mb-0">
          {uitleningen.map((u) => (
            <li key={u.id} className="mb-2">
              <strong>{u.title_name}</strong>
              {u.title_arranger && ` - ${u.title_arranger}`}
              <div style={{ fontSize: '0.875rem', color: u.teLaat ? 'var(--danger-letters)' : 'var(--text-light)' }}>
                {u.expected_return
                  ? t(u.teLaat ? 'profile.uitleningen.teLaat' : 'profile.uitleningen.terugVoor', {
                      datum: formatDate(u.expected_return),
                    })
                  : t('profile.uitleningen.sinds', { datum: formatDate(u.date_out) })}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
