import api from './client';

export interface Privacyverklaring {
  vereniging: string;
  /** Markdown; `null` als de vereniging er geen in Tutti heeft gezet. */
  tekst: string | null;
  bijgewerktOp: string | null;
}

/** Werkt ook zonder inlog. */
export const getPrivacyverklaring = async (associationId: string): Promise<Privacyverklaring> => {
  const { data } = await api.get(`/privacyverklaring/${encodeURIComponent(associationId)}`);
  return data;
};

export const zetPrivacyverklaring = async (tekst: string): Promise<Privacyverklaring> => {
  const { data } = await api.put('/privacyverklaring', { tekst });
  return data;
};
