import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  digitsOnly,
  formatTicketNumber,
  formatTime,
  isValidPhone,
  maskPhone,
  pluralize,
  weekdaysText,
  whatsappLink,
} from '../../src/lib/format.ts';

test('formatTicketNumber preenche com zeros e trata vazio', () => {
  assert.equal(formatTicketNumber(1), '001');
  assert.equal(formatTicketNumber(15), '015');
  assert.equal(formatTicketNumber(123), '123');
  assert.equal(formatTicketNumber(1234), '1234');
  assert.equal(formatTicketNumber(null), '—');
  assert.equal(formatTicketNumber(undefined), '—');
});

test('maskPhone aplica a máscara brasileira enquanto digita', () => {
  assert.equal(maskPhone(''), '');
  assert.equal(maskPhone('7'), '(7');
  assert.equal(maskPhone('71'), '(71');
  assert.equal(maskPhone('719'), '(71) 9');
  assert.equal(maskPhone('7199999'), '(71) 9999-9');
  assert.equal(maskPhone('71999991234'), '(71) 99999-1234');
  assert.equal(maskPhone('7133334444'), '(71) 3333-4444');
  assert.equal(maskPhone('(71) 99999-1234 xx'), '(71) 99999-1234');
});

test('maskPhone remove o 55 de quem cola com código do país', () => {
  assert.equal(maskPhone('+55 71 99999-1234'), '(71) 99999-1234');
});

test('isValidPhone aceita vazio, 10 ou 11 dígitos, com ou sem +55', () => {
  assert.equal(isValidPhone(''), true);
  assert.equal(isValidPhone('(71) 99999-1234'), true);
  assert.equal(isValidPhone('7133334444'), true);
  assert.equal(isValidPhone('+55 71 99999-1234'), true);
  assert.equal(isValidPhone('12345'), false);
  assert.equal(isValidPhone('719999912345678'), false);
});

test('digitsOnly', () => {
  assert.equal(digitsOnly('(71) 9-9999.1234'), '71999991234');
});

test('whatsappLink prefixa 55 e codifica o texto', () => {
  const url = whatsappLink('71999991234', 'Olá! Sua senha: 007');
  assert.equal(url, 'https://wa.me/5571999991234?text=Ol%C3%A1!%20Sua%20senha%3A%20007');
  assert.ok(whatsappLink('5571999991234', 'x').startsWith('https://wa.me/5571999991234'));
});

test('weekdaysText descreve os dias de funcionamento', () => {
  assert.equal(weekdaysText([6]), 'aos sábados');
  assert.equal(weekdaysText([5, 6]), 'às sextas e aos sábados');
  assert.equal(weekdaysText([4, 5, 6]), 'às quintas, às sextas e aos sábados');
  assert.equal(weekdaysText([]), 'em dias a definir');
});

test('formatTime usa o fuso America/Sao_Paulo', () => {
  // 17:05 UTC = 14:05 em São Paulo (UTC-3)
  assert.equal(formatTime('2026-12-19T17:05:00Z'), '14:05');
  assert.equal(formatTime(null), '—');
  assert.equal(formatTime('lixo'), '—');
});

test('pluralize', () => {
  assert.equal(pluralize(1, 'pessoa', 'pessoas'), 'pessoa');
  assert.equal(pluralize(0, 'pessoa', 'pessoas'), 'pessoas');
  assert.equal(pluralize(4, 'pessoa', 'pessoas'), 'pessoas');
});
