/**
 * Een melding in het logboek blijft één regel.
 *
 * Een id uit het adres mag een gecodeerd regeleinde bevatten (`%0A`). Stond
 * dat zo in de melding, dan leek de rest in de console een eigen logregel.
 */

import { Writable } from 'stream';
import winston from 'winston';
import { expect, it } from 'vitest';
import { maskeerFormaat } from '../../logging/maskeerFormaat';

it('schrijft een regeleinde in een melding uit', () => {
  const regels: string[] = [];
  const logger = winston.createLogger({
    format: maskeerFormaat(),
    transports: [
      new winston.transports.Stream({
        stream: new Writable({
          write(stuk, _codering, klaar) {
            regels.push(String(stuk));
            klaar();
          },
        }),
        format: winston.format.printf(({ level, message }) => `${level}: ${message}`),
      }),
    ],
  });

  logger.info(`Titel verwijderd: ${decodeURIComponent('x%0Aerror: verzonnen%1B[31m')}`);

  expect(regels.join('').trimEnd()).toBe('info: Titel verwijderd: x\\nerror: verzonnen\\u001b[31m');
});
