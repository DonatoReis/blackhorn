package dns

func PublicResolvers() []Resolver {
	return []Resolver{
		{ID: "cloudflare-1", Name: "Cloudflare Primary", Address: "1.1.1.1", SupportsUDP: true, SupportsDOT: true, DOTHostname: "cloudflare-dns.com"},
		{ID: "cloudflare-2", Name: "Cloudflare Secondary", Address: "1.0.0.1", SupportsUDP: true, SupportsDOT: true, DOTHostname: "cloudflare-dns.com"},
		{ID: "google-1", Name: "Google Public DNS 1", Address: "8.8.8.8", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.google"},
		{ID: "google-2", Name: "Google Public DNS 2", Address: "8.8.4.4", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.google"},
		{ID: "quad9-1", Name: "Quad9 Primary", Address: "9.9.9.9", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.quad9.net"},
		{ID: "quad9-2", Name: "Quad9 Secondary", Address: "149.112.112.112", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.quad9.net"},
		{ID: "adguard-1", Name: "AdGuard DNS 1", Address: "94.140.14.14", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.adguard-dns.com"},
		{ID: "adguard-2", Name: "AdGuard DNS 2", Address: "94.140.15.15", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.adguard-dns.com"},
		{ID: "cleanbrowsing-1", Name: "CleanBrowsing Security 1", Address: "185.228.168.9", SupportsUDP: true, SupportsDOT: true, DOTHostname: "security-filter-dns.cleanbrowsing.org"},
		{ID: "cleanbrowsing-2", Name: "CleanBrowsing Security 2", Address: "185.228.169.9", SupportsUDP: true, SupportsDOT: true, DOTHostname: "security-filter-dns.cleanbrowsing.org"},
		{ID: "controld-1", Name: "Control D Free DNS 1", Address: "76.76.2.0", SupportsUDP: true, SupportsDOT: true, DOTHostname: "p2.freedns.controld.com"},
		{ID: "controld-2", Name: "Control D Free DNS 2", Address: "76.76.10.0", SupportsUDP: true, SupportsDOT: true, DOTHostname: "p2.freedns.controld.com"},
		{ID: "mullvad-1", Name: "Mullvad DNS 1", Address: "194.242.2.2", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.mullvad.net"},
		{ID: "mullvad-2", Name: "Mullvad DNS 2", Address: "194.242.2.3", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns.mullvad.net"},
		{ID: "dns0-1", Name: "DNS0.eu 1", Address: "193.110.81.0", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns0.eu"},
		{ID: "dns0-2", Name: "DNS0.eu 2", Address: "185.253.5.0", SupportsUDP: true, SupportsDOT: true, DOTHostname: "dns0.eu"},
		{ID: "opendns-1", Name: "OpenDNS 1", Address: "208.67.222.222", SupportsUDP: true, SupportsDOT: false},
		{ID: "opendns-2", Name: "OpenDNS 2", Address: "208.67.220.220", SupportsUDP: true, SupportsDOT: false},
		{ID: "comodo-1", Name: "Comodo Secure DNS 1", Address: "8.26.56.26", SupportsUDP: true, SupportsDOT: false},
		{ID: "comodo-2", Name: "Comodo Secure DNS 2", Address: "8.20.247.20", SupportsUDP: true, SupportsDOT: false},
	}
}
