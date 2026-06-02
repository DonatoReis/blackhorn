package modules

import "strings"

// soft404Markers são títulos que indicam soft 404 independente do status HTTP.
var soft404Markers = []string{
	"not found", "404", "page not found", "doesn't exist",
	"não encontrado", "não existe", "página não encontrada",
	"erro 404", "error 404", "file not found", "resource not found",
	"the page you", "no page found", "nothing here",
	"page doesn't exist", "this page is gone", "no longer exists",
}

// isSoft404 detecta respostas HTTP 200 que são na prática erros ou landing pages vazias.
// Usa título, word count e content-length — todos capturados pelo httpx com as flags atuais.
// Conservador: só filtra quando há evidência clara (título com marcador OU página quase vazia).
func isSoft404(title string, words, contentLength int) bool {
	t := strings.ToLower(strings.TrimSpace(title))
	for _, marker := range soft404Markers {
		if strings.Contains(t, marker) {
			return true
		}
	}
	// Resposta quase vazia: words>0 garante que não é redirect sem body (content-length=0 válido).
	// Threshold conservador: words<5 evita descartar APIs JSON curtas (ex: {"status":"ok"} tem ~3 words).
	if words > 0 && words < 5 && contentLength < 300 {
		return true
	}
	return false
}

// isSoftBody detecta soft 404 pelo corpo da resposta quando não há title/words disponíveis.
// Usado pelo katana que recebe o body cru da resposta inline.
func isSoftBody(body string) bool {
	if body == "" {
		return false
	}
	// Body muito curto com conteúdo de erro = soft 404 quase certo.
	if len(body) < 600 {
		lower := strings.ToLower(body)
		for _, marker := range soft404Markers {
			if strings.Contains(lower, marker) {
				return true
			}
		}
	}
	return false
}
