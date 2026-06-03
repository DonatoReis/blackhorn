package evidence

import (
	"strings"
	"testing"
)

func BenchmarkEntropyEvidencePreview(b *testing.B) {
	content := []byte(strings.Repeat("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<html>BLACKHORN evidence fragment</html>\n", 512))
	for i := 0; i < b.N; i++ {
		if entropy(content) == 0 {
			b.Fatal("entropy should be positive")
		}
	}
}
