'use strict';
/* Faturas inventadas, para experimentar. */

const EXAMPLE_FILE =
  'Data;Fornecedor;N.º fatura;Total;NIF;IBAN\n18/12/2026;Transportes Fictícios;7781;96,20 €;501111115;\n19/12/2026;Café Inventado;2247;58,00 €;502222220;PT50003500000000000000126\n31/02/2026;Gráfica Ensaio;FT 160;210,00 €;509999999;PT50009900000000000000119\n21/12/2026;Papelaria Exemplo;FT2026/52;a confirmar;500000000;PT50000201231234567890154\n;Total;;364,20 €;;';
/* Extrato inventado, a condizer com as faturas do exemplo. */
const EXAMPLE_BANK =
  'Extrato de conta (inventado)\nPeríodo;01/12/2026 a 20/12/2026\n\nData mov.;Data valor;Descrição;Débito;Crédito;Saldo\n01/12/2026;01/12/2026;TRF LIMPEZAS MODELO A-118;1.230,00;;8.770,00\n03/12/2026;03/12/2026;TRF PAPELARIA EXEMPLO;184,50;;8.585,50\n04/12/2026;04/12/2026;TRF PAPELARIA EXEMPLO;184,50;;8.401,00\n09/12/2026;09/12/2026;RECEBIMENTO CLIENTE;;2.000,00;10.401,00\n11/12/2026;11/12/2026;COMISSAO MANUTENCAO CONTA;5,20;;10.395,80\n14/12/2026;14/12/2026;TRF PAPELARIA EXEMPLO FT 2026/0049;74,30;;10.321,50\n';
function exampleStore() {
  const TERMS = { 'Limpezas Modelo': 15, 'Papelaria Exemplo': 30, 'Gráfica Ensaio': 15 };
  const mk = (id, f, n, t, d, c, i, status, g) => ({
    id,
    f,
    n,
    t,
    d,
    c,
    i,
    status,
    okAt: status === 'paid' ? id : 0,
    paidOn: status === 'paid' ? d : '',
    ...(g ? { g } : {}),
    ...(TERMS[f] ? { p: TERMS[f] } : {})
  });
  const P = 'PT50000201231234567890154',
    L = 'PT50003300000000000000105',
    G = 'PT50009900000000000000119';
  return {
    v: 1,
    items: [
      mk(1, 'Limpezas Modelo', '501234560', 'A-118', '2026-12-01', 123000, L, 'paid', 'Limpeza'),
      mk(2, 'Papelaria Exemplo', '500000000', 'FT 2026/0045', '2026-12-02', 18450, P, 'paid', 'Material de escritório'),
      mk(3, 'Gráfica Ensaio', '509999999', 'FT 106', '2026-12-06', 144478, G, 'paid', 'Publicidade'),
      mk(4, 'Limpezas Modelo', '501234560', 'A-131', '2026-12-15', 123000, 'PT50001800000000000000190', 'new', 'Limpeza'),
      mk(5, 'Papelaria Exemplo', '500000000', 'FT2026/45', '2026-12-05', 18450, P, 'new', 'Material de escritório'),
      mk(6, 'Gráfica Ensaio', '509999999', 'FT 151', '2026-12-06', 144478, G, 'new', 'Publicidade'),
      mk(7, 'Café Inventado', '502222220', '2201', '2026-12-09', 9620, 'PT50003500000000000000126', 'new'),
      mk(8, 'Papelaria Exemplo', '500000000', 'FT 2026/0049', '2026-12-10', 7430, P, 'new', 'Material de escritório'),
      mk(9, 'Limpezas Modelo', '501234560', 'A-102', '2026-11-03', 98000, L, 'paid', 'Limpeza')
    ]
  };
}
