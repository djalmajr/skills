# UX flows com `e2e`

Use `/ux-flows` para documentar o que uma pessoa precisa fazer, percorrer a jornada com o perfil dela e investigar o que acontece quando ela cancela, recarrega ou tenta de novo. O catálogo e os relatórios ficam no projeto. A exploração usa o framework `e2e` quando a equipe o habilita.

## Quando usar cada modo

### Catálogo

No assistente, abra o projeto consumidor e escolha uma operação.

```text
/ux-flows list
/ux-flows new
/ux-flows discover
/ux-flows run <id-ou-caminho>
/ux-flows all
/ux-flows explore <id-ou-caminho>
/ux-flows doctor
```

Use `new` quando uma funcionalidade introduzir uma nova meta de usuário. Use `discover` quando ainda não houver catálogo ou quando uma migração deixou a lista desatualizada.

Um fluxo começa no ponto de entrada e descreve ações visíveis, como clicar, preencher e selecionar. Ele não deve saltar para uma rota interna. Se a pessoa só consegue alcançar uma tela digitando a URL, isso é uma descoberta de usabilidade, e não um atalho válido para o teste.

### Walkthrough de usabilidade

Use `/ux-flows run <id-ou-caminho>` para uma jornada e `/ux-flows all` para todas, sempre em sequência. A persona verifica descoberta, clareza, feedback, atrito, erros, fidelidade ao design e autenticidade dos dados. O relatório fica no diretório `usability` do catálogo configurado.

O walkthrough responde se uma pessoa consegue completar a meta. Uma automação que clica no botão correto não prova que o rótulo era compreensível. Uma tela bonita também não prova que os valores exibidos vieram da operação realizada.

### Exploração com `e2e`

Use `/ux-flows explore <id-ou-caminho>` quando quiser procurar comportamentos ainda não descritos no fluxo. A exploração do `e2e` trabalha melhor com charters curtos, cada um com uma intenção clara. Exemplos:

- assumir uma tarefa e recarregar antes de abrir o formulário;
- cancelar uma operação e confirmar que nenhum registro mudou;
- provocar um erro de validação e verificar se a mensagem explica como continuar;
- concluir uma operação, voltar ao painel e conferir o estado persistido.

O agente registra as ações e os achados da exploração. Um achado só vira defeito confirmado quando um teste reproduz a falha. Depois, transforme o caso confirmado em uma regressão com locators e asserções determinísticas do runner nativo do projeto. A exploração não substitui essa regressão.

O comando `e2e explore` usa um modelo para escolher as ações. O MCP oferece ao assistente uma sessão do aplicativo e devolve a linha de teste correspondente a cada ação. Para uma regressão que precisa rodar sem modelo, use seletores e asserções determinísticas no runner do projeto. [Exploração](https://e2e.com/docs/explore) · [MCP](https://e2e.com/docs/coding-agents)

## Configuração por projeto

Um projeto pode criar `skills.config.json` na raiz. O arquivo é opcional e só registra escolhas do projeto. Há um modelo copiável em [`skills/ux-flows/templates/skills.config.json`](../../skills/ux-flows/templates/skills.config.json). Versões de dependências continuam no lockfile, a configuração do runner continua no runner e o contrato de validação continua no `VALIDATION.md` ou no equivalente existente.

```json
{
  "version": 1,
  "ux": {
    "catalogRoot": "docs/ux",
    "walkthrough": {
      "tool": "session-browser",
      "requirement": "required"
    },
    "exploration": {
      "tool": "e2e",
      "requirement": "optional"
    },
    "regression": {
      "tool": "playwright",
      "root": "e2e"
    }
  }
}
```

O `catalogRoot` é a pasta que contém as jornadas, as personas e os relatórios. Agrupe os fluxos por funcionalidade. Neste exemplo, uma tarefa aberta no painel que termina na emissão de um parecer pertence a Tarefas.

```text
docs/ux/
  flows/tarefas/assumir-tarefa.md
  flows/pareceres/emitir-parecer.md
  personas/parecerista.md
  usability/
e2e/tests/                 # suíte executável deste projeto
```

Um projeto pequeno pode começar com `flows/<id>.md`. Quando uma área crescer, pode ganhar subpastas. O ID no frontmatter continua o mesmo. A skill localiza os arquivos recursivamente e o diagnóstico aponta os caminhos de IDs duplicados. Guarde os specs no diretório habitual da suíte, como `e2e/` ou `tests/e2e/`. O framework usa `.e2e/` para artefatos de execução.

Sem configuração explícita, a skill procura `docs/ux/flows/`, `docs/e2e/flows/` e `e2e/flows/`. Se encontrar um catálogo, usa-o. Se encontrar vários, o time escolhe um em `ux.catalogRoot`. Assim um projeto antigo pode adotar a nova skill com os arquivos onde já estão.

### Ferramentas e requisitos

Em cada modo, `required` faz o diagnóstico falhar se a ferramenta estiver ausente, `optional` produz uma sugestão e `disabled` desativa o modo. Um problema em exploração permite continuar listando e documentando fluxos. O walkthrough usa `session-browser` por padrão e também aceita `e2e` quando o MCP for o navegador escolhido. Para regressões, a configuração aceita `playwright` ou `e2e`.

Para declarar pré-requisitos próprios, acrescente `requirements` dentro de `ux`. Cada entrada recebe `command` ou `file`, com `requirement` obrigatório e uma `hint` opcional. Por exemplo:

```json
{
  "requirements": [
    { "command": "docker", "requirement": "optional", "hint": "Instale Docker para usar a pilha local." },
    { "file": "fixtures/tarefas.json", "requirement": "required", "hint": "Prepare a massa de tarefas de demonstração." }
  ]
}
```

## Diagnosticar e instalar

Execute `/ux-flows doctor` no assistente. Ele lê o catálogo e a configuração, verifica os executáveis e arquivos locais e indica como preparar cada dependência ausente. Avisos opcionais permitem continuar. A presença do pacote pode ser comprovada localmente. O navegador da sessão, o registro do MCP, a disponibilidade do modelo e os dados válidos para a jornada são conferidos na execução do modo escolhido.

Se o projeto já declara dependências, restaure-as com o gerenciador e o lockfile existentes. Para adotar o framework em um projeto npm, o assistente pode sugerir `npx e2e init`. Esse comando prepara arquivos de configuração, exemplo e instruções de agente. Escolha o motor web, configure o endereço e o modelo se for explorar e instale as dependências no diretório indicado. Com o CLI instalado, `e2e doctor` verifica a configuração específica do framework. [Instalação oficial](https://e2e.com/docs/quickstart)

## Evidência que vale

O resultado final precisa demonstrar o estado que a pessoa deveria observar. Uma notificação de sucesso isolada não prova que a alteração persistiu. Depois de uma ação que grava dados, confira pelo menos uma destas transições:

- a linha recarregada mostra o novo responsável;
- o registro reaparece com o valor editado;
- a seleção cancelada continua disponível;
- o placar, a situação ou o histórico refletem a última operação;
- a tentativa inválida deixa a tela em estado seguro e mostra uma instrução compreensível.

Use os valores produzidos na própria jornada e confronte-os com a resposta real do aplicativo. Texto fixo, dados de exemplo ou um resultado que não corresponde à entrada são achados de autenticidade, ainda que a interface pareça correta.

## Exemplo de trabalho

Considere o fluxo “assumir uma tarefa de parecer”. O walkthrough como parecerista deve começar no painel, localizar uma tarefa sem responsável, confirmar a atribuição e verificar a linha depois da recarga. Uma exploração pode acrescentar o charter “assumir a tarefa, recarregar e abrir para emissão”.

Se a exploração encontrar uma linha que continua sem responsável, reproduza o caso com um teste do runner nativo. O teste deve preparar uma tarefa descartável, executar as ações pela interface e afirmar o responsável após a recarga e a abertura do formulário. O relatório de exploração ajuda a localizar o problema. O teste determinístico passa a impedir a regressão.

## Migração

`ux-persona` foi incorporada ao `ux-flows`. Personas comuns continuam disponíveis dentro da skill e personas de projeto continuam tendo precedência em `personas/`. O comando para uma jornada continua sendo `ux-flows run <id-ou-caminho>`.

Fluxos e relatórios antigos podem permanecer no diretório configurado. Apenas referências a `/ux-persona` precisam ser atualizadas para `/ux-flows run <fluxo>`. Relatórios históricos não precisam ser reescritos. A convenção `docs/ux/` vale para novos projetos e não exige uma migração retroativa.

O Webwright não faz mais parte desse fluxo. Scripts e artefatos antigos podem continuar arquivados para consulta, mas novas explorações usam `e2e` e novas regressões usam o runner nativo do projeto. A definição de cada fluxo não deve ser substituída por scripts gerados.

## Referências

- [Skill `ux-flows`](../../skills/ux-flows/SKILL.md)
- [`e2e` para agentes de código](https://e2e.com/docs/coding-agents)
- [Exploração com `e2e`](https://e2e.com/docs/explore)
- [Cache e replay do `e2e`](https://e2e.com/docs/cache)
- [Quickstart do `e2e`](https://e2e.com/docs/quickstart)
