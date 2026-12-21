# Gestock 1.4.12

- Janela de Entrada de material mais alta, com mais sugestões visíveis.
- Lote opcional, registado como SEM LOTE quando vazio.
- Validade opcional, apresentada como Sem validade nos inventários e relatórios.

# Gestock 1.4.11

- Redefinição da palavra-passe por número mecanográfico, com troca obrigatória no próximo login.
- Correção do número de lote no Armazém de Saúde, com motivo e registo no histórico.
- Confirmações dentro da aplicação para devolver o foco ao fechar.

# Gestock 1.4.10

- Histórico com detalhes imediatamente abaixo da saída selecionada e botão de fecho destacado.
- Cores dos botões de Utilizadores, Veículos e Encomendas ajustadas à ação.
- X de fecho maior e centrado e contorno do campo Username corrigido.
- Gerir grupos retirado da Administração e lista de Bloqueios com usernames em vez de emails.
- Reutilização do username e do número mecanográfico de contas eliminadas, preservando o histórico.

# Gestock 1.4.9

- Configurar e Editar abrem imediatamente abaixo do material selecionado.
- Pesquisa de materiais sem acentos nas listas e nas sugestões, incluindo o levantamento do Posto Médico.
- Botão Guardar alterações a verde no formulário de edição.
- Botões da confirmação de saída centrados e fecho das janelas com um X branco num círculo vermelho.

# Gestock 1.4.8

- Corrige o alinhamento em Administração → Utilizadores. Os dados da conta ficam numa linha própria e os comandos ajustam-se à largura da janela.

# Gestock 1.4.7

- Pesquisa por nome, marca e número interno na Gestão de Material e nos dois inventários.
- Novo ícone de Gestão de Material e Administração imediatamente antes do Gestor de permissões.
- Criação de contas com número mecanográfico de 7 ou 8 algarismos e troca obrigatória da palavra-passe inicial. Pesquisa de utilizadores por username ou número mecanográfico e eliminação com preservação do histórico.
- Reutilização do nome e da marca de materiais eliminados.
- Eliminação seletiva na Reciclagem com confirmação.

# Gestock 1.4.6

- Campos e botão alinhados no formulário de fornecedores, com a nota por baixo do telefone.
- Cabeçalho do catálogo sem os três comandos antigos. A exportação continua disponível em Relatórios.
- Marca opcional ao adicionar ou editar materiais.

# Gestock 1.4.5

- Reciclagem com restauro de materiais, lotes, veículos, fornecedores e encomendas. Materiais com stock não podem ser apagados.
- Códigos internos automáticos, fornecedor e quantidade de alerta ao criar materiais.
- Telefone com nove dígitos ou 0 e website opcional nos fornecedores.
- Quatro designações de cargo com as permissões anteriores de administração e moderação.
- Movimentos com pesquisa e filtros por data e utilizador. Histórico de gestão e atividade administrativa no mesmo painel.
- Confirmação das saídas do Posto Médico, novos ícones e cores nos botões e no modo noite.
- Relatórios PDF com menos notas explicativas.

# Gestock 1.4.4

- O instalador passa a chamar-se Gestock-Setup.exe para evitar conflitos com o processo Gestock.exe durante a atualização.
- A janela de alertas tem margens ajustáveis e espaçamento entre as tabelas.
- As notificações respeitam os temas claro e escuro.

# Gestock 1.4.3

- Modo noite e modo claro com preferência guardada no dispositivo. Remoção da barra de menus do Windows.
- Alertas de stock e validade na Administração e ao iniciar sessão, com limites por material.
- Notas de encomenda por fornecedor, edição e reemissão com numeração anual NE 0001/XX.
- Documentos A4 com o brasão, a fénix, marca de água, divisórias vermelhas e paginação.

# Gestock 1.4.2

- Logótipo da fénix e novos fundos em cinzento claro, vermelho e branco no ecrã de bloqueio e nas janelas da aplicação.
- Fénix com fundo transparente nos ícones do Windows e nos relatórios PDF.

# Gestock 1.4.1

- Fornecedores com dados de contacto e associação a materiais.
- Lista ordenada de reposição do Posto Médico, com quantidade exigida, contagem física e sugestão de reposição.
- Consulta separada do stock do Posto Médico para moderadores e administradores.
- Alertas no login para lotes vencidos ou com validade nos próximos 30 dias e para stock disponível no Armazém de Saúde até 10% acima do mínimo.
- Navegação atualizada, ícone do histórico em azul e recursos do logótipo para a pesquisa do Windows.

A versão usa a migração `20261111173508_gestock_v141.sql`.

## Gestock 1.4.0

Lotes agrupados por material e remoção de um lote apenas no local escolhido, com motivo e auditoria. No Posto Médico, acesso mínimo de Moderador; no Armazém de Saúde, Administrador. Lotes sem quantidade deixam automaticamente de aparecer no inventário ativo e nos relatórios de stock, preservando o histórico das operações. Histórico pessoal com uma linha por saída e botão de detalhes. Dashboard corrigida no primeiro login. Gestão de stocks renomeada para Gestão de Material, sem quantidades obrigatórias; opções individuais na barra lateral, com as permissões anteriores e eliminação de lotes configurável pelo Developer dentro dos cargos mínimos.

## Gestock 1.3.2

Correção da identidade e dos ícones Windows: o logótipo inclui as resoluções usadas pelo menu Iniciar, pesquisa e barra de tarefas. A aplicação declara o mesmo AppID do instalador e a atualização renova os ícones dos atalhos existentes. Mantém o nome Gestock, o instalador Gestock.exe e a versão no canto inferior direito.

## Gestock 1.3.1

O programa, o atalho, o nome no Windows e o instalador apresentam apenas Gestock. A versão instalada aparece discretamente no canto inferior direito, incluindo no ecrã de login e nos painéis. O nome do instalador passa a Gestock.exe; os metadados de versão e a atualização automática são mantidos.

## Gestock 1.3.0

Histórico pessoal de saídas, navegação reorganizada com secção Atualizações e gestor de permissões autónomo. Todos os itens e Pedidos de itens retirados do menu. Campos de entrada/reposição alinhados; quantidades indisponíveis assinaladas a vermelho por material. Correções administrativas de stock por lote nos dois locais, com motivo, auditoria e recusa de valores desatualizados. Migração gestock_v130 aplicada e verificada no Supabase.

## Gestock 1.2.0

Correções na gravação de veículos e imagens; criação administrativa de contas corrigida; alteração obrigatória da palavra-passe no primeiro acesso das novas contas (mínimo de 6 caracteres exigido pelo Supabase). Matriz de permissões de stock editável pelo Developer com validação no servidor. Entradas e reposições separadas; entradas sem limite de três dígitos. Movimentos auditados com utilizador, incluindo o histórico. Símbolos SVG, cores mais vivas, logout compacto, favoritos removidos da navegação, usernames em maiúsculas e slogan Gestão de armazenamentos. PDF com emissor/data/hora e rodapé Gestock/direitos reservados.

# Gestock 1.1.0

Saídas por veículo único com vários materiais e idempotência; gestão administrativa de veículos e mini imagens; sugestões com seleção obrigatória; quantidades de três dígitos; stocks ocultos para utilizadores; relatórios PDF sem coluna de checkboxes; dashboard e navegação por cargo; Developer exclusivo; CSV/criação exclusivos do Developer; permissões em Português; cores mais vivas, crédito e terminação de sessão revista.

Migração e função de contas ativadas no servidor autorizado. Os scripts de migração não devem ser reaplicados. O modelo público app-config.js permanece vazio; configurar localmente antes de compilar. Instalador de testes sem assinatura digital. Consultar VALIDATION-v110.md.
