# Pesos e Tokens — versão site

Site 100% estático (HTML/CSS/JavaScript), sem servidor e sem Functions.
O modelo roda no navegador de quem visita. Feito para publicar no
**Cloudflare Pages** a partir do **GitHub**, no plano gratuito.

## O que tem no site

- **Desenhar**: rede neural maior que a do APK (784 → 256 → 96 → 19 classes:
  dígitos 0–9 e letras A E H I L O T U X), barras de probabilidade, grade de
  pesos, pesos aleatórios/restaurar e treino no navegador com o seu desenho.
- **Histórias**: duas histórias ao mesmo tempo, continuadas por tokens, com
  número configurável (tokens por vez × repetir vezes), criatividade
  (temperatura), candidatos com porcentagem, salvar/compartilhar/baixar.
- **Dicionário** pesquisável da camada carregada e **mini-aulas** em pt-BR.
- Fonte ativável, tema escuro, responsivo para celular e PC.

## Camadas do modelo (detecção automática do aparelho)

O site detecta memória aproximada (`navigator.deviceMemory`), núcleos
(`hardwareConcurrency`), conexão (`navigator.connection`: tipo, velocidade e
economia de dados), tela e se é celular, e escolhe a maior camada que não
deve travar. O modelo é dividido em pedaços pequenos (maior arquivo: ~4 MB,
bem abaixo do limite de 25 MiB do Cloudflare Pages) e cada pedaço só baixa
quando é usado, com barra de progresso e cache do navegador.

| Camada | Dicionário | Tamanho total | Contextos (ordem maior) |
|---|---|---|---|
| Leve | 16.000 tokens | ~7,5 MB | 338 mil trigramas |
| Média | 32.000 tokens | ~25,8 MB | 567 mil 4-gramas |
| Grande | 50.000 tokens | ~43,5 MB | 1,48 milhão de 4-gramas |
| Máxima | 65.536 tokens | ~48 MB | 1,52 milhão de 4-gramas |

Corpus de treino: cerca de 34 milhões de tokens em português.

### Botão “Using a powerful model even at the risk of it crashing”

- **Desmarcado** (padrão): automático seguro — a detecção escolhe a camada e
  o seletor manual fica travado.
- **Marcado**: apenas **libera** você para escolher a camada manualmente; o
  site respeita sua escolha e **não rebaixa sozinho** antes de travar. Não
  força a camada máxima sozinho.
- Ao sair do site e entrar de novo, **tudo volta ao normal**: botão
  desmarcado e modelo no automático. Essa preferência não é salva.
- Se o carregamento falhar com a opção marcada, o site mostra o erro e
  oferece voltar ao automático, sem recarregar em loop.

## Como publicar (GitHub → Cloudflare Pages)

1. Crie um repositório novo no GitHub (ex.: `pesos-e-tokens-web`), público.
2. Envie **o conteúdo desta pasta** para o repositório (o `index.html` precisa
   ficar na raiz). Não envie a pasta `.scratch/` (ela está no `.gitignore`).
3. No Cloudflare: **Workers & Pages → Create → Pages → Connect to Git** e
   escolha o repositório.
4. Configuração de build: **Framework preset: None**, **Build command:
   (vazio)**, **Build output directory: `/`** (a raiz).
5. Clique em **Save and Deploy**. Em 1–2 minutos o site fica no ar num
   endereço `*.pages.dev`. Cada novo envio ao GitHub republica sozinho.

Limites do plano gratuito respeitados: site estático, ~110 arquivos (limite
20.000), maior arquivo ~4 MB (limite 25 MiB), sem Functions.

## Fontes do corpus e atribuições

- Wikinews, Wikivoyage e Wikilivros em português — CC BY-SA
  (dumps de dumps.wikimedia.org).
- Livros em domínio público do Project Gutenberg (Machado de Assis, Eça de
  Queirós, Camilo Castelo Branco e outros), ortografia normalizada.
- Corpus próprio e trechos da Wikipédia em português (CC BY-SA) do app
  Android Pesos e Tokens, com peso maior no treino.

O modelo é estatístico (n-gramas com backoff): aprendeu padrões de palavras,
não entende o mundo e pode escrever frases sem sentido. Não é um LLM.

## Ferramentas

- `tools/build_model.py` — constrói as camadas a partir das contagens.
- `tools/train_nn.py` — treina a rede neural do desenho.
- `tools/test_site.mjs` — testes locais (`node tools/test_site.mjs`).


## Nota desta cópia de publicação

Nesta cópia, os pedaços binários do modelo estão como texto base64 (arquivos `*.bin.b64`, cerca de 33% maiores) para poderem ser enviados ao GitHub pelo conector, que só aceita texto. O site decodifica no navegador do visitante; o comportamento é o mesmo. O cache de longo prazo em `_headers` continua valendo para `/model/*`.
