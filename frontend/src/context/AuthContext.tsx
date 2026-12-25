import { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { User, LoginResponse } from '../types';
import { login as apiLogin, logout as apiLogout, getProfile } from '../api/auth';
import { clearPersistedCache } from '../lib/queryClient';
import { clearDownloadTokenCache } from '../utils/downloadUrl';
import { wisBewaardeAntwoorden } from '../lib/browseropslag';
import { pasTaalvoorkeurToe } from '../utils/taalvoorkeur';

interface AuthContextType {
  user: User | null;
  login: (email: string, password: string, mfaCode?: string) => Promise<LoginResponse>;
  loginWithToken: (token: string, user: User) => void;
  logout: () => void;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Wis wat er op dit apparaat van de gebruiker is bewaard: bij het uitloggen, en
 * als er na een verlopen sessie iemand anders inlogt.
 */
function wisOpslagVanGebruiker() {
  // En de offline opslag, want die overleefde het uitloggen.
  //
  // De database heeft een vaste naam en de bewaarde gegevens dragen geen
  // gebruiker- of verenigingsid. Wie na het uitloggen als lid van een andere
  // vereniging inlogt, hield daardoor het repertoire, de repetities, de
  // favorieten, het profiel en de annotaties van zijn voorganger. Op een
  // gedeelde tablet in de repetitieruimte is dat geen randgeval maar de
  // normale gang van zaken.
  //
  // De synchronisatiewachtrij overleefde het ook. Dat is het ergste deel: de
  // nieuwe gebruiker verstuurt de openstaande wijzigingen van de vorige met
  // zijn eigen token, en aan de serverkant is dat niet van echt te
  // onderscheiden.
  //
  // `clearAllData` wist ook de database van voor december 2026, als die op
  // dit apparaat nog niet was overgezet.
  //
  // Bewust zonder await: uitloggen mag niet blijven hangen op een database
  // die niet meewerkt. Een fout bij het opruimen wordt gelogd, niet
  // doorgegeven - de gebruiker is dan hoe dan ook uitgelogd.
  //
  // De opslagmodule wordt hier pas opgehaald en niet bovenaan geïmporteerd.
  // AuthContext zit in het schild dat iedereen binnenhaalt, ook wie alleen
  // het inlogscherm ziet. Uitloggen is het enige moment waarop hij hier nodig
  // is, en dan is een extra verzoek niet erg.
  import('../lib/offlineStorage')
    .then((m) => m.clearAllData())
    .catch((fout: unknown) => {
      console.error('Offline gegevens konden niet worden gewist bij uitloggen:', fout);
    });

  // En de kopieën van antwoorden en bladmuziek die de service worker bewaart.
  wisBewaardeAntwoorden().catch((fout: unknown) => {
    console.error('Bewaarde antwoorden konden niet worden gewist bij uitloggen:', fout);
  });
}

const LAATSTE_GEBRUIKER = 'laatste_gebruiker';

/** Een verlopen sessie logt niet uit, dus dan staat alles van de vorige gebruiker er nog. */
function wisBijAndereGebruiker(id: string) {
  const vorige = localStorage.getItem(LAATSTE_GEBRUIKER);
  if (vorige && vorige !== id) {
    clearPersistedCache();
    wisOpslagVanGebruiker();
  }
  localStorage.setItem(LAATSTE_GEBRUIKER, id);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Initialize user from localStorage for instant loading (no spinner on cold starts)
  const [user, setUser] = useState<User | null>(() => {
    try {
      const cachedUser = localStorage.getItem('user');
      if (!cachedUser) {
        return null;
      }
      const gelezen: unknown = JSON.parse(cachedUser);

      // Alleen een object telt als gebruiker. `JSON.parse` gooit wel op halve
      // tekst, maar niet op een geldige waarde van de verkeerde soort
      // ('"ruud"', '123', '[]'). Zo'n waarde is waar, dus de app ging ermee
      // door alsof er iemand was ingelogd: het inlogscherm is dan onbereikbaar
      // (dat stuurt ingelogde bezoekers weg) terwijl elk veld van die
      // "gebruiker" leeg is.
      if (typeof gelezen !== 'object' || gelezen === null || Array.isArray(gelezen)) {
        return null;
      }
      return gelezen as User;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    let mounted = true;

    try {
      const token = localStorage.getItem('token');
      if (token) {
        // Verify token in background and update user data (no loading spinner)
        getProfile()
          .then((freshUser) => {
            if (mounted) {
              setUser(freshUser);
              void pasTaalvoorkeurToe(freshUser.taal);
              try {
                localStorage.setItem('user', JSON.stringify(freshUser));
              } catch {
                // Ignore localStorage write errors
              }
            }
          })
          .catch(() => {
            if (mounted) {
              try {
                localStorage.removeItem('token');
                localStorage.removeItem('user');
              } catch {
                // Ignore localStorage errors
              }
              setUser(null);
            }
          });
      }
    } catch {
      // Ignore localStorage errors
    }

    return () => {
      mounted = false;
    };
  }, []);

  const login = async (email: string, password: string, mfaCode?: string): Promise<LoginResponse> => {
    const response = await apiLogin(email, password, mfaCode);

    // If MFA is required, return the response without setting user
    if (response.requiresMfa) {
      return response;
    }

    // Successful login
    if (response.token && response.user) {
      wisBijAndereGebruiker(response.user.id);
      localStorage.setItem('token', response.token);
      localStorage.setItem('user', JSON.stringify(response.user));
      setUser(response.user);
      void pasTaalvoorkeurToe(response.user.taal);
    }

    return response;
  };

  const loginWithToken = (token: string, userData: User) => {
    wisBijAndereGebruiker(userData.id);
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const logout = () => {
    // Eerst de sessie aan de serverkant intrekken. Alleen het token in de
    // browser weggooien liet het token zelf geldig tot het verliep: wie het
    // had afgeluisterd of uit een gedeelde browser had gehaald, kon ermee
    // door. Bewust zonder await, net als het opruimen hieronder: is de server
    // onbereikbaar, dan is de gebruiker lokaal toch uitgelogd.
    let token: string | null = null;
    try {
      token = localStorage.getItem('token');
    } catch {
      // Geen toegang tot localStorage: dan is er ook geen token om in te trekken
    }
    if (token) {
      void apiLogout(token).catch((fout: unknown) => {
        console.error('Sessie kon niet aan de serverkant worden beëindigd:', fout);
      });
    }

    localStorage.removeItem('token');
    localStorage.removeItem('user');
    // Remove the persisted React Query cache so no cached data lingers after logout
    clearPersistedCache();

    // En het kortlopende downloadtoken. Dat hangt vier minuten in het geheugen
    // en kan geen Authorization-kop meesturen, dus het staat in de URL van elke
    // pasfoto en elk pdf-fragment. Bleef het staan, dan haalde de volgende
    // gebruiker op een gedeelde tablet zijn afbeeldingen op met het token van
    // zijn voorganger.
    clearDownloadTokenCache();

    wisOpslagVanGebruiker();

    setUser(null);
  };

  const refreshProfile = async () => {
    const profile = await getProfile();
    setUser(profile);
    // Ook de bewaarde kopie bijwerken. Anders begint een herladen pagina met
    // de oude stand - bijvoorbeeld nog met de vlag dat het wachtwoord
    // gewijzigd moet worden - tot het profiel opnieuw is opgehaald.
    try {
      localStorage.setItem('user', JSON.stringify(profile));
    } catch {
      // Ignore localStorage write errors
    }
  };

  return (
    <AuthContext.Provider value={{ user, login, loginWithToken, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
