# Verificador de Faturas

Ferramenta gratuita, para uma pessoa, que ajuda a verificar faturas de fornecedores **antes de pagar**. Corre no browser, sem conta nem instalação. Se quiseres, corre também como programa no teu computador, a que podes ligar o Claude.

**Experimentar:** https://inagoria.github.io/verificador-faturas/

![Verificação de uma fatura de um fornecedor que mudou de IBAN](docs/ecra.png)

## O fluxo

1. **Adicionar:** ficheiro Excel (.xlsx) ou CSV, faturas em PDF ou fotografia (pelo código QR ou, num PDF sem ele, pelo texto, com a página ao lado para confirmares), linhas coladas do Excel, ou uma fatura à mão. As colunas são reconhecidas em qualquer ordem e um relatório diz o que entrou e o que ficou de fora.
2. **Verificar:** uma a uma, em tabela ou por fornecedor, com pesquisa e ordenação.
3. **Pagar:** lista a pagar, vencimentos (em atraso, próximos 7 dias), faturas retidas e registo do que já foi pago. O vencimento vem da fatura ou do prazo que deres ao fornecedor.
4. **Conciliar com o banco:** importas o extrato (Excel ou CSV) e cada pagamento é comparado com as faturas. Confirmas e ficam pagas com a data do banco.
5. **Custos:** o que foi pago e o que falta pagar, por mês ou semana, por fornecedor e por categoria. Exporta para Excel ou Power BI.

   No Chrome e no Edge pode manter um Excel sempre atualizado: no Power BI basta carregar em Atualizar. Esse ficheiro não é cifrado.

O que foi pago conta na data de pagamento; o que falta pagar, na data da fatura. A categoria dá-se uma vez a cada fornecedor.

## O que avisa

- IBAN diferente do último que confirmaste para esse fornecedor
- fatura passada a um NIF que não é o teu, ou a consumidor final (o teu aprende-se com as que validas)
- valor muito acima do habitual, com pelo menos duas faturas confirmadas do fornecedor
- mesmo fornecedor com outro NIF; nota de crédito; data no futuro ou com mais de um ano
- fornecedor novo: ainda não confirmaste nenhuma conta dele
- fatura repetida, mesmo com o número escrito de outra forma (`FT 2026/0045` e `FT2026/45`)
- número parecido noutra data; mesmo valor no mesmo dia
- o mesmo IBAN em fornecedores diferentes
- IBAN ou NIF com dígito de controlo errado; data que não existe; dados em falta

Já tens faturas pagas num Excel? Importa-as com **São antigas, já pagas**: os IBAN delas passam a ser os conhecidos e só os fornecedores mesmo novos dão aviso.

Na conciliação: pagamentos de faturas por validar ou retidas, possíveis pagamentos em duplicado, faturas marcadas como pagas que não estão no extrato e contas diferentes (quando o extrato mostra o IBAN). O extrato fica só em memória, não é guardado.

Um alerta é um pedido para confirmares, não uma prova de erro. Não haver alertas não garante que está tudo certo.

## Usar

Abre o [site](https://inagoria.github.io/verificador-faturas/), ou faz **Code → Download ZIP** no GitHub, extrai e abre `index.html`. Para experimentar sem dados teus, usa **Carregar o exemplo**, ou importa `teste.csv`: são faturas inventadas com problemas de propósito.

## Os teus dados

Ficam no browser onde os meteste (e, se quiseres, num ficheiro teu). Limpar o histórico ou os dados do site apaga-os: guarda cópias em **Os meus dados**, ou liga um ficheiro. Se tiveres alterações sem cópia, a aplicação lembra-te. A aplicação não envia os teus dados para lado nenhum; se lhe ligares uma IA, lê a secção seguinte.

## No teu computador, com o Claude (opcional)

Um programa pequeno (`servidor/`, sem dependências) serve a aplicação em `http://127.0.0.1:4820`, só para esse computador, e guarda os dados na pasta «Verificador de Faturas» do teu utilizador, com uma cópia por dia. Por MCP, uma IA pode usar os mesmos dados.

| A IA pode | A IA não pode |
|---|---|
| adicionar faturas que leu, sempre por verificar e com a marca «Lida por IA» | validar, marcar como paga, corrigir ou apagar |
| ver alertas e o que falta pagar, sem os IBAN | saltar as regras: os alertas são os da aplicação |

**Ligar ao Claude para computador:** cria a extensão com `npm run extensao` e instala o ficheiro `verificador-faturas.mcpb` nas definições do Claude, em Extensões. Não precisa de Node instalado; a aplicação fica disponível enquanto o Claude estiver aberto.

**Só o programa:** com o [Node](https://nodejs.org) 20 ou mais recente, abre `iniciar-windows.bat` ou `iniciar-mac.command` (ou `npm run servidor`). Para trazer o que tens no site, guarda lá uma cópia e repõe-na aqui.

**O que sai do computador:** o que deres à IA para ler e as respostas que ela pede vão para o serviço dessa IA. O programa recusa pedidos de outros sites e de outros computadores, mas não protege de outros programas que já corram no teu.

## Palavra-passe (opcional)

[Mapa do percurso da informação](docs/mapa.svg).


Em **Os meus dados** podes cifrar o que fica no browser, o ficheiro no computador e as cópias de segurança (AES-GCM 256, chave derivada com PBKDF2-SHA256, 600 000 voltas). A palavra-passe não é guardada: **se a esqueceres, não há recuperação**.

**Protege:** quem abrir o ficheiro ou uma cópia (pasta partilhada, pen, email) ou procurar nos dados do browser não lê as faturas; um ficheiro alterado é recusado.

**Não protege:** um computador com software malicioso; quem usar a aplicação enquanto está desbloqueada; uma palavra-passe curta ou fácil de adivinhar; o que copiares ou exportares para o Excel, incluindo o Excel sempre atualizado; cópias, linhas coladas ou ficheiros importados que já existiam sem cifra (apaga-os).

## Ficheiro no computador (Chrome e Edge)

Em **Os meus dados** podes ligar um ficheiro `.json`: cada alteração passa a ser gravada nele. Se o ficheiro e o browser ficarem diferentes (por exemplo, depois de o usares noutro computador), a aplicação mostra o conflito em vez de escrever por cima. Nos outros browsers, usa a cópia de segurança.

## Limites

Lê a primeira folha do ficheiro; não lê `.xls` antigo. De uma fotografia lê só o código QR das faturas portuguesas, que não traz o nome do fornecedor. De um PDF sem QR procura os dados no texto e aprende onde cada fornecedor os põe; não lê digitalizações, letra manuscrita nem as linhas de artigos, e só aceita valores em euros. Não faz pagamentos nem confirma que uma conta pertence ao fornecedor.

## O código

| Ficheiro | O que tem |
|---|---|
| `core.js` | regras e leitura de texto, sem ecrã |
| `xlsx.js` | leitura de ficheiros Excel |
| `costs.js` | contas por período, fornecedor e categoria |
| `bank.js` | leitura do extrato e conciliação |
| `qr.js`, `scan.js` | código QR e texto das faturas; `lib/` tem as duas bibliotecas que os leem |
| `capture.js` | encontra os dados no texto de um PDF e aprende por fornecedor |
| `excelfile.js` | o Excel que se atualiza sozinho |
| `xlsxwrite.js` | escrita do ficheiro Excel |
| `store.js` | o que se guarda no browser e como muda |
| `datafile.js` | o ficheiro de dados no computador |
| `cifra.js` | cifra com palavra-passe |
| `views.js` | o que aparece no ecrã |
| `app.js` | o que acontece quando carregas ou escreves |
| `remote.js` | conversa com o programa em `servidor/` e junta o que mudou dos dois lados |
| `servidor/` | `servidor.js` (página e pedidos), `dados.js` (disco e cópias), `ia.js` (o que a IA pode fazer), `mcp.js` (protocolo) |
| `example.js` | faturas inventadas para experimentar |

Sem passo de construção. As únicas bibliotecas são jsQR e pdf.js (Apache-2.0), guardadas em `lib/` e carregadas só para ler PDF e códigos QR.

## Testes

- `npm test`: regras, leitura de Excel, cifra, servidor e MCP (só precisa do Node)
- `npm install && npm run test:browser`: usa a aplicação num browser (instala o Playwright)

Feita com apoio de IA. O tipo de letra IBM Plex Sans tem licença própria em `fonts/LICENSE.txt`.
