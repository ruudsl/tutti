import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { currentLocale } from '../utils/locale';
import { useAuth } from '../context/AuthContext';
import { getInvoice, type Invoice } from '../api/accounting';
import { getFactuurgegevens } from '../api/settings';
import './InvoicePrinter.css';

interface InvoicePrinterProps {
  invoice: Invoice;
  onClose: () => void;
}

/**
 * Printable invoice view. Renders as a full-screen overlay with an
 * A4-formatted invoice and a print button. The invoice detail (including
 * line items) is fetched on open; the list item passed in is used as a
 * fallback while loading. Only the invoice itself is printed.
 */
export default function InvoicePrinter({ invoice, onClose }: InvoicePrinterProps) {
  const { t } = useTranslation();
  const { user } = useAuth();

  const associationName = user?.associationName || 'Harmonie';

  // The invoice list endpoint does not include line items, fetch the detail.
  const { data: detail } = useQuery({
    queryKey: ['invoice', invoice.id],
    queryFn: () => getInvoice(invoice.id),
  });

  const { data: afzender } = useQuery({ queryKey: ['factuurgegevens'], queryFn: getFactuurgegevens });

  const inv = detail ?? invoice;
  const lines = inv.lines ?? [];

  // Zonder btw geen btw-kolom en geen btw-regel, ook geen nul procent, maar wel
  // de reden. Bij 9% op kaarten is die er niet: dan weten we niet waarom deze
  // factuur geen btw heeft.
  const metBtw = inv.vatAmount > 0 || lines.some((line) => line.vatRate > 0);
  const reden = !metBtw && inv.vatScheme && inv.vatScheme !== 'laag' ? inv.vatScheme : null;

  // Scope the @media print "hide everything else" rules to this overlay
  // being open (the CSS is bundled globally, so the rules must not affect
  // printing of other pages).
  useEffect(() => {
    document.body.classList.add('invoice-printing');
    return () => document.body.classList.remove('invoice-printing');
  }, []);

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString(currentLocale(), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat(currentLocale(), { style: 'currency', currency: 'EUR' }).format(amount);
  };

  const handlePrint = () => {
    window.print();
  };

  const title =
    inv.invoiceType === 'credit_note' ? t('printTemplates.invoice.creditNoteTitle') : t('printTemplates.invoice.title');

  // Rechtstreeks in de body: binnen de pagina schoof de factuur bij het printen
  // op met de ruimte van het menu, en kwam er een lege tweede pagina achteraan.
  return createPortal(
    <div className="invoice-printer" role="dialog" aria-modal="true" aria-label={title}>
      {/* Controls - hidden when printing */}
      <div className="print-controls no-print">
        <button className="btn btn-outline" onClick={onClose}>
          {t('common.close')}
        </button>
        <button className="btn btn-primary" onClick={handlePrint}>
          {t('printTemplates.invoice.printButton')}
        </button>
      </div>

      {/* Printable area */}
      <div className="print-area invoice-document">
        <header className="invoice-header">
          <div className="association-name">{associationName}</div>
          {/* Een inkoopfactuur komt van de leverancier, niet van de vereniging. */}
          {afzender && inv.invoiceType !== 'purchase' && (
            <address className="association-details">
              {afzender.address && <div>{afzender.address}</div>}
              {(afzender.postalCode || afzender.city) && (
                <div>{[afzender.postalCode, afzender.city].filter(Boolean).join(' ')}</div>
              )}
              {afzender.country && afzender.country !== 'Nederland' && <div>{afzender.country}</div>}
              {afzender.kvkNumber && (
                <div>
                  {t('settings.factuurgegevens.kvkNumber')}: {afzender.kvkNumber}
                </div>
              )}
              {afzender.vatNumber && (
                <div>
                  {t('settings.factuurgegevens.vatNumber')}: {afzender.vatNumber}
                </div>
              )}
            </address>
          )}
          <h1 className="invoice-title">{title}</h1>
        </header>

        <div className="invoice-meta">
          <div className="billed-to">
            <h2>{t('printTemplates.invoice.billedTo')}</h2>
            <div className="relation-name">{inv.relationName}</div>
            {inv.relationEmail && <div className="relation-email">{inv.relationEmail}</div>}
          </div>
          <table className="invoice-info">
            <tbody>
              <tr>
                <th scope="row">{t('printTemplates.invoice.invoiceNumber')}</th>
                <td>{inv.invoiceNumber}</td>
              </tr>
              <tr>
                <th scope="row">{t('printTemplates.invoice.invoiceDate')}</th>
                <td>{formatDate(inv.invoiceDate)}</td>
              </tr>
              <tr>
                <th scope="row">{t('printTemplates.invoice.dueDate')}</th>
                <td>{formatDate(inv.dueDate)}</td>
              </tr>
              {inv.reference && (
                <tr>
                  <th scope="row">{t('printTemplates.invoice.reference')}</th>
                  <td>{inv.reference}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {inv.description && <p className="invoice-description">{inv.description}</p>}

        <table className="invoice-lines">
          <thead>
            <tr>
              <th className="col-description">{t('printTemplates.invoice.description')}</th>
              <th className="col-number">{t('printTemplates.invoice.quantity')}</th>
              <th className="col-number">{t('printTemplates.invoice.unitPrice')}</th>
              {metBtw && <th className="col-number">{t('printTemplates.invoice.vatRate')}</th>}
              <th className="col-number">{t('printTemplates.invoice.lineTotal')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <td className="col-description">{line.description}</td>
                <td className="col-number">{line.quantity}</td>
                <td className="col-number">{formatCurrency(line.unitPrice)}</td>
                {metBtw && <td className="col-number">{line.vatRate}%</td>}
                <td className="col-number">{formatCurrency(line.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <table className="invoice-totals avoid-break">
          <tbody>
            {metBtw && (
              <>
                <tr>
                  <th scope="row">{t('printTemplates.invoice.subtotal')}</th>
                  <td>{formatCurrency(inv.subtotal)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('printTemplates.invoice.vatAmount')}</th>
                  <td>{formatCurrency(inv.vatAmount)}</td>
                </tr>
              </>
            )}
            <tr className="grand-total">
              <th scope="row">{t('printTemplates.invoice.total')}</th>
              <td>{formatCurrency(inv.total)}</td>
            </tr>
            {inv.amountPaid > 0 && (
              <>
                <tr>
                  <th scope="row">{t('printTemplates.invoice.amountPaid')}</th>
                  <td>{formatCurrency(inv.amountPaid)}</td>
                </tr>
                <tr>
                  <th scope="row">{t('printTemplates.invoice.amountDue')}</th>
                  <td>{formatCurrency(inv.amountDue)}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>

        {reden && <p className="invoice-vat-note">{t(`printTemplates.invoice.zonderBtw.${reden}`)}</p>}

        {inv.amountDue > 0 && inv.invoiceType !== 'credit_note' && (
          <section className="payment-instructions avoid-break">
            <h2>{t('printTemplates.invoice.paymentInstructions')}</h2>
            <p>
              {t('printTemplates.invoice.paymentInstructionsText', {
                amount: formatCurrency(inv.amountDue),
                dueDate: formatDate(inv.dueDate),
                invoiceNumber: inv.invoiceNumber,
              })}
            </p>
            {inv.paymentReference && (
              <p>
                {t('printTemplates.invoice.paymentReference')}: <strong>{inv.paymentReference}</strong>
              </p>
            )}
          </section>
        )}

        {inv.notes && (
          <section className="invoice-notes avoid-break">
            <h2>{t('printTemplates.invoice.notes')}</h2>
            <p>{inv.notes}</p>
          </section>
        )}
      </div>
    </div>,
    document.body,
  );
}
