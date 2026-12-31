export const UPDATE_LOGS = [
  {
    version: '1.1.34',
    title: 'Arraste as musicas para ordenar a playlist',
    date: '31/12/2026',
    changes: [
      'Com os grupos desligados, arraste as musicas da playlist para mudar a ordem. Perto da borda a lista rola sozinha; Esc cancela.',
      '"Baixar da nuvem" agora traz as musicas e os grupos na mesma ordem da playlist original. Antes elas chegavam embaralhadas.',
      'No celular (versao 0.5.6), basta baixar da nuvem de novo para arrumar as playlists que ja estavam fora de ordem.',
    ],
  },
  {
    version: '1.1.33',
    title: 'Cortes no ponto certo e editor visual',
    date: '31/12/2026',
    changes: [
      'Os cortes agora acontecem no ponto exato. Antes, em muitos MP3, o player podia pular para alguns segundos antes ou depois do que foi marcado.',
      'Novo editor de cortes no Painel do Maestro: a barra mostra o desenho do som, acompanha a musica tocando e leva para qualquer momento com um clique.',
      'Marque um corte arrastando sobre a barra (ou com "Inicio aqui" e "Fim aqui"), ajuste puxando as bordas, com zoom e tempos em decimos de segundo.',
      'O botao "Ouvir" toca o trecho em volta do corte, para conferir como ficou antes de salvar.',
      'Se algum corte antigo foi marcado compensando o erro, ele pode precisar de um ajuste no novo editor.',
    ],
  },
  {
    version: '1.1.32',
    title: 'Corrige o erro 403 ao baixar do YouTube',
    date: '29/12/2026',
    changes: [
      'Musicas que davam "HTTP Error 403: Forbidden" ao baixar do YouTube voltam a baixar.',
      'Na primeira vez, o NianPlay pode baixar sozinho um componente extra (Deno, cerca de 45 MB) que o YouTube passou a exigir. Nao precisa instalar nada.',
      'A mensagem de erro do download ficou mais clara quando o YouTube recusa o arquivo.',
    ],
  },
  {
    version: '1.1.31',
    title: 'Aleatorio do player respeita os grupos',
    date: '22/12/2026',
    changes: [
      'Ligar o aleatorio pelo icone do player agora mantem as musicas de cada grupo juntas e em ordem; so a ordem dos grupos e das faixas avulsas e sorteada.',
      'Desligar o aleatorio volta para a ordem normal da playlist.',
    ],
  },
  {
    version: '1.1.30',
    title: 'Aleatorio a partir de um grupo',
    date: '22/12/2026',
    changes: [
      'Com o aleatorio ligado e os grupos ativos, tocar um grupo agora comeca por ele e continua em ordem aleatoria com os demais grupos e faixas avulsas.',
      'O botao de aleatorio do player passa a aparecer aceso quando a playlist foi embaralhada por grupos.',
    ],
  },
  {
    version: '1.1.29',
    title: 'Historico de atualizacoes completo',
    date: '07/11/2026',
    changes: [
      'Corrige a tela de atualizacoes, que nao mostrava as mudancas da versao 1.1.28.',
    ],
  },
  {
    version: '1.1.28',
    title: 'Playlists sem duplicatas na nuvem e link para o bot',
    date: '07/11/2026',
    changes: [
      'Corrige playlists duplicadas na nuvem: uma playlist com o mesmo nome agora substitui a versao anterior ao enviar.',
      'Ao enviar para a nuvem, as copias antigas das suas playlists sao removidas da Comunidade.',
      'Nao e mais possivel ter duas playlists com o mesmo nome na conta (maiusculas e espacos extras nao contam como diferenca).',
      'Duplicar e importar playlists com um nome que ja existe cria automaticamente "Nome (2)".',
      'Playlists com nomes repetidos que ja existiam sao renomeadas uma vez ao abrir o app.',
      'Novo botao Copiar link do bot na playlist, para tocar no Discord com /nianplay e /group.',
    ],
  },
  {
    version: '1.1.27',
    title: 'Link personalizado na verificacao de links',
    date: '22/10/2026',
    changes: [
      'Verificar links agora tem um campo para colar o link certo do YouTube quando ele nao aparece nas sugestoes.',
      'O campo funciona mesmo sem pesquisar e confere na hora se o link e de um video do YouTube.',
      'Links colados em qualquer formato (youtu.be, com playlist ou com ?si=) sao salvos no formato padrao.',
    ],
  },
  {
    version: '1.1.26',
    title: 'Links das musicas corretos e verificacao de links',
    date: '22/10/2026',
    changes: [
      'Corrige o link das musicas baixadas pela aba Downloads (link, busca do YouTube e Spotify), que se perdia ao adicionar o arquivo na biblioteca.',
      'Corrige a aba Spotify, que podia salvar o link do YouTube na musica errada por ter um nome parecido.',
      'Baixar faixas faltantes agora liga cada download ao arquivo exato, mesmo com varios downloads ao mesmo tempo, e nao liga nada se o download falhar.',
      'O mesmo video escrito de formas diferentes (youtu.be, com playlist ou com ?si=) agora e reconhecido como o mesmo link ao sincronizar e importar.',
      'Links perdidos de musicas baixadas pelo app sao recuperados automaticamente pelo historico de downloads.',
      'Novo botao Verificar links nas playlists: mostra as faixas sem link e, se voce quiser, busca no YouTube ate 3 opcoes para voce escolher a certa.',
      'Nomes de arquivo com acentos ficam corretos ao baixar.',
    ],
  },
  {
    version: '1.1.25',
    title: 'Otimizacao completa: ate 45% menos memoria e metade da CPU',
    date: '22/10/2026',
    changes: [
      'Ate 45% menos memoria RAM: com uma playlist aberta o app caiu de 1,2 GB para 662 MB (tocando musica: de 734 MB para 602 MB).',
      'Metade do uso de CPU enquanto toca musica: de 61% para 28% de um nucleo do processador.',
      'A interface ficou 81% menos ocupada durante a reproducao e recalcula o layout da tela 94% menos vezes.',
      'A Biblioteca agora tem 86% menos elementos na tela (de 12.803 para 1.770) e o app abre cerca de 22% mais rapido.',
      'Numeros medidos no mesmo computador e com a mesma biblioteca (319 musicas), comparando a versao 1.1.21 com esta.',
      'O progresso da musica atualiza so a barra de tempo, em vez de redesenhar todas as telas varias vezes por segundo.',
      'Biblioteca, playlists (inclusive a visualizacao por grupos) e a janela de adicionar faixas desenham so as faixas visiveis, mesmo com milhares de musicas.',
      'As capas nas listas usam miniaturas leves geradas em segundo plano, em vez da imagem original inteira.',
      'Os desfoques individuais de cada faixa e botao foram removidos, reduzindo muito o uso da placa de video, principalmente com wallpaper.',
      'As barrinhas animadas do player usam uma animacao que nao recalcula o layout da tela.',
      'Os dados ficam em memoria e sao salvos em segundo plano, sem travar o app a cada alteracao.',
      'A fila do player tem um arquivo proprio e nao e mais regravada inteira a cada 5 segundos.',
      'Abrir playlists, reordenar, exportar, importar, equalizar e sincronizar com a nuvem ficou mais rapido em bibliotecas grandes.',
      'As paginas sao carregadas sob demanda, deixando a abertura do app mais leve.',
      'Corrige a equalizacao (LUFS), que podia apagar edicoes feitas enquanto ela estava rodando.',
      'Corrige capas com # ou acentos no caminho do arquivo, que nao apareciam nas listas.',
      'Corrige a tela cheia, que mostrava por um instante a capa da musica anterior ao trocar de faixa.',
      'Mais seguranca: musicas, capas e wallpapers sao carregados por um canal proprio do app, com a protecao web do Electron ligada, e so arquivos de midia podem ser abertos.',
      'Biblioteca, playlists e fila sao migradas automaticamente; nada precisa ser configurado.',
    ],
  },
  {
    version: '1.1.21',
    title: 'Icone do aplicativo restaurado',
    date: '15/07/2026',
    changes: [
      'Restaura o icone antigo do NianPlay no executavel e no instalador.',
      'Gera a build com edicao de recursos do Windows ativada novamente.',
    ],
  },
  {
    version: '1.1.20',
    title: 'Correcao do player e nuvem',
    date: '15/07/2026',
    changes: [
      'Corrige clique e arraste na timeline do player apos o redesign visual.',
      'A busca de tempo agora continua funcionando mesmo quando o mouse sai da barra durante o arraste.',
      'Corrige a camada do menu da conta para os botoes de enviar e baixar da nuvem voltarem a receber clique.',
    ],
  },
  {
    version: '1.1.19',
    title: 'Nova identidade visual',
    date: '11/06/2026',
    changes: [
      'Redesign completo da interface com nova navegacao, player, paineis, paginas e modais.',
      'Melhora a hierarquia visual, a densidade das listas e a adaptacao da interface a diferentes tamanhos de janela.',
      'Corrige o menu de opcoes das playlists para abrir acima das capas e dos demais conteudos.',
    ],
  },
  {
    version: '1.1.18',
    title: 'Notas de atualizacao mais claras',
    date: '31/05/2026',
    changes: [
      'Quando a release vier com nota generica, o app agora mostra automaticamente o changelog interno da versao.',
      'Corrige o texto exibido em Atualizacoes para sempre mostrar o que mudou de forma util.',
    ],
  },
  {
    version: '1.1.17',
    title: 'Sessao do player persistente',
    date: '31/05/2026',
    changes: [
      'Ao fechar e abrir o app, a fila do player agora e restaurada automaticamente.',
      'A musica atual volta no mesmo ponto em que foi interrompida.',
      'Tambem restaura volume, shuffle e ordem da fila embaralhada da sessao anterior.',
    ],
  },
  {
    version: '1.1.16',
    title: 'Tempo limpo dos cortes',
    date: '13/05/2026',
    changes: [
      'Trechos cortados deixam de contar na duracao e no progresso exibidos pelo player.',
      'Corrige o botao de voltar quando a interrupcao cortada esta no inicio da musica.',
      'Buscar na barra de progresso passa a usar o tempo da musica sem os cortes.',
    ],
  },
  {
    version: '1.1.15',
    title: 'Logs de atualizacao',
    date: '12/05/2026',
    changes: [
      'Adiciona uma nova aba Logs no menu lateral.',
      'Mostra uma lista de versoes com as mudancas de cada atualizacao.',
      'Destaca a versao atual instalada.',
    ],
  },
  {
    version: '1.1.14',
    title: 'Cortes de musica',
    date: '08/05/2026',
    changes: [
      'Adiciona cortes nao destrutivos no Painel do Maestro para pular interrupcoes.',
      'O player pula automaticamente os trechos marcados sem alterar o arquivo original.',
      'Recortes sao salvos na biblioteca, playlists, comunidade e sincronizacao com a nuvem.',
      'A faixa em reproducao e atualizada imediatamente ao salvar cortes ou ganho.',
    ],
  },
  {
    version: '1.1.13',
    title: 'Correcao da nuvem',
    date: '07/05/2026',
    changes: [
      'Corrige a camada do menu de sincronizacao da conta.',
      'Botoes de enviar e baixar da nuvem voltam a receber clique corretamente.',
    ],
  },
  {
    version: '1.1.12',
    title: 'Playlists sobre wallpaper',
    date: '07/05/2026',
    changes: [
      'Adiciona fundo escuro arredondado atras da lista de faixas dentro das playlists.',
      'Aplica fundo translucido nas faixas normais, pesquisadas e agrupadas.',
      'Melhora o contraste dos estados ativo, hover e arrastar em playlists com wallpaper.',
    ],
  },
  {
    version: '1.1.11',
    title: 'Visual e sincronizacao',
    date: '07/05/2026',
    changes: [
      'Melhora a leitura da biblioteca com wallpaper personalizado.',
      'Deixa biblioteca, barra lateral e player mais arredondados.',
      'Corrige identidade de musicas na importacao, exportacao e sincronizacao para evitar faixas trocadas.',
      'Salva mais metadados das faixas sincronizadas, incluindo YouTube, album, duracao, capa e posicao.',
    ],
  },
  {
    version: '1.1.10',
    title: 'Login persistente e changelog',
    date: '29/04/2026',
    changes: [
      'Mantem a conta logada ao fechar e reabrir o aplicativo.',
      'Corrige a origem usada pelo login do Google no app instalado.',
      'Adiciona notas de atualizacao no banner e na tela de configuracoes.',
    ],
  },
  {
    version: '1.1.9',
    title: 'Google Auth no app instalado',
    date: '29/04/2026',
    changes: [
      'Serve o app empacotado por localhost para evitar dominio nao autorizado no Firebase.',
      'Ajusta o fluxo de autenticacao do Google no aplicativo instalado.',
    ],
  },
  {
    version: '1.1.8',
    title: 'Reels e login',
    date: '29/04/2026',
    changes: [
      'Adiciona download de Reels como video.',
      'Corrige o fluxo de popup do login com Google.',
    ],
  },
  {
    version: '1.1.7',
    title: 'Wallpaper persistente',
    date: '28/04/2026',
    changes: [
      'Corrige selecao e salvamento de wallpapers personalizados.',
      'Mantem o modo do wallpaper ao reiniciar o app.',
    ],
  },
  {
    version: '1.1.6',
    title: 'Wallpaper personalizado',
    date: '28/04/2026',
    changes: [
      'Adiciona wallpaper personalizado com imagem ou video.',
      'Inclui modos normal, borrado e transparente.',
    ],
  },
  {
    version: '1.1.5',
    title: 'Conta personalizada',
    date: '28/04/2026',
    changes: [
      'Adiciona customizacao de conta com nome, foto de perfil e moldura.',
      'Sincroniza informacoes do perfil com a nuvem.',
    ],
  },
  {
    version: '1.1.4',
    title: 'YouTube e metadados',
    date: '28/04/2026',
    changes: [
      'Melhora o vinculo de musicas baixadas com links do YouTube nos metadados.',
      'Ajusta exportacao de playlists para YouTube usando os links salvos.',
    ],
  },
]

export function getUpdateLogByVersion(version) {
  if (!version) return null
  return UPDATE_LOGS.find(v => v.version === version) || null
}
