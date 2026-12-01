// La rotación de CUENTAS_SECRETO tiene que conservar las contraseñas: se
// descifra con el secreto viejo y se vuelve a cifrar con el nuevo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cifrar, descifrar, secretoDe } from '../../api/_cuentaBase.mjs';

const VIEJO = secretoDe({ CUENTAS_SECRETO: 'secreto-viejo-de-32-caracteres-000' });
const NUEVO = secretoDe({ CUENTAS_SECRETO: 'secreto-nuevo-de-32-caracteres-111' });

test('el hash sobrevive a la rotación', () => {
  const hashArgon2 = '$argon2id$v=19$m=19456,t=2,p=1$abc$def';
  const paqueteViejo = cifrar(hashArgon2, VIEJO);
  const claro = descifrar(paqueteViejo, VIEJO);
  const paqueteNuevo = cifrar(claro, NUEVO);

  assert.equal(descifrar(paqueteNuevo, NUEVO), hashArgon2);
  assert.throws(() => descifrar(paqueteNuevo, VIEJO), 'el secreto viejo ya no abre');
});

test('un paquete manipulado no descifra', () => {
  const paquete = cifrar('contenido', NUEVO);
  const partes = paquete.split('.');
  const alterado = [partes[0], partes[1], partes[2], Buffer.from('otracosa').toString('base64url')].join('.');
  assert.throws(() => descifrar(alterado, NUEVO));
});

test('el secreto derivado cambia con CUENTAS_SECRETO', () => {
  assert.notEqual(VIEJO, NUEVO);
  const heredado = secretoDe({ SURREAL_PASS: 'pdi_web_pass' });
  assert.equal(heredado, 'pdi-auth-v1:pdi_web_pass');
  assert.throws(() => secretoDe({}), /CUENTAS_SECRETO/);
});
