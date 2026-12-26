/** De opmaak van de pagina's voor kaartkopers zonder account. */
export const publicTicketStijl = `
  .public-ticket-page {
    min-height: 100vh;
    background: linear-gradient(135deg, var(--background) 0%, var(--surface-hover) 100%);
    padding: 2rem;
  }

  .public-ticket-container {
    max-width: 700px;
    margin: 0 auto;
  }

  .concert-header {
    text-align: center;
    margin-bottom: 2rem;
    padding: 2rem;
    background: var(--surface);
    border-radius: 1rem;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  }

  .concert-header h1 {
    font-size: 2rem;
    margin: 0 0 1rem 0;
    color: var(--text);
  }

  .concert-meta {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    color: var(--text-muted);
  }

  .concert-date {
    font-size: 1.1rem;
  }

  /* Alleen de eerste letter: capitalize maakte er in het Nederlands
     "Zaterdag 21 November 2026" van. */
  .concert-date::first-letter {
    text-transform: uppercase;
  }

  .concert-location {
    font-size: 1rem;
  }

  .concert-description {
    margin-top: 1rem;
    color: var(--text-light);
    line-height: 1.6;
  }

  .ticket-section {
    background: var(--surface);
    border-radius: 1rem;
    padding: 1.5rem;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  }

  .notice-card {
    text-align: center;
    padding: 2rem;
  }

  .notice-card h3 {
    color: var(--text);
    margin: 0 0 0.5rem 0;
  }

  .notice-card p {
    color: var(--text-muted);
    margin: 0;
  }

  .error-card {
    text-align: center;
    padding: 3rem;
    background: var(--surface);
    border-radius: 1rem;
  }

  .error-card h2 {
    color: var(--danger-letters);
    margin: 0 0 0.5rem 0;
  }

  .error-card p {
    color: var(--text-muted);
    margin: 0;
  }

  .loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 3rem;
    background: var(--surface);
    border-radius: 1rem;
  }

  @media (max-width: 768px) {
    .public-ticket-page {
      padding: 1rem;
    }

    .concert-header {
      padding: 1.5rem;
    }

    .concert-header h1 {
      font-size: 1.5rem;
    }

    .ticket-section {
      padding: 1rem;
    }
  }
`;
