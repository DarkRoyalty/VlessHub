package xraybridge

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestEnsureTunInboundAddsMissingTun(t *testing.T) {
	input := `{"log":{"loglevel":"warning"},"inbounds":[],"outbounds":[]}`

	output, err := ensureTunInbound(input)
	if err != nil {
		t.Fatalf("ensureTunInbound returned error: %v", err)
	}

	var config struct {
		Inbounds []struct {
			Tag      string         `json:"tag"`
			Protocol string         `json:"protocol"`
			Settings map[string]any `json:"settings"`
		} `json:"inbounds"`
	}
	if err := json.Unmarshal([]byte(output), &config); err != nil {
		t.Fatalf("output is not valid JSON: %v", err)
	}
	if len(config.Inbounds) != 1 {
		t.Fatalf("expected one inbound, got %d", len(config.Inbounds))
	}
	if config.Inbounds[0].Protocol != "tun" || config.Inbounds[0].Tag != "tun-in" {
		t.Fatalf("unexpected TUN inbound: %+v", config.Inbounds[0])
	}
	if config.Inbounds[0].Settings["mtu"] != float64(1500) {
		t.Fatalf("unexpected TUN settings: %+v", config.Inbounds[0].Settings)
	}
}

func TestEnsureTunInboundDoesNotDuplicateExistingTun(t *testing.T) {
	input := `{"inbounds":[{"tag":"custom-tun","protocol":"tun","settings":{"mtu":1400}}]}`

	output, err := ensureTunInbound(input)
	if err != nil {
		t.Fatalf("ensureTunInbound returned error: %v", err)
	}
	if output != input {
		t.Fatalf("existing TUN config should be preserved unchanged; got %s", output)
	}
}

func TestEnsureTunInboundRejectsInvalidConfigurations(t *testing.T) {
	tests := []struct {
		name  string
		input string
	}{
		{name: "invalid JSON", input: `{"inbounds":`},
		{name: "top-level array", input: `[]`},
		{name: "inbounds is not an array", input: `{"inbounds":{}}`},
		{name: "invalid inbound item", input: `{"inbounds":["not-an-object"]}`},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if _, err := ensureTunInbound(test.input); err == nil {
				t.Fatal("expected invalid configuration to be rejected")
			}
		})
	}
}

func TestEnsureTunInboundHandlesNullAndMissingInbounds(t *testing.T) {
	for _, input := range []string{`{}`, `{"inbounds":null}`} {
		output, err := ensureTunInbound(input)
		if err != nil {
			t.Fatalf("ensureTunInbound(%s) returned error: %v", input, err)
		}
		if !strings.Contains(output, `"protocol":"tun"`) {
			t.Fatalf("TUN inbound was not added: %s", output)
		}
	}
}

func TestRestoreEnvRestoresPreviousValueAndUnsetState(t *testing.T) {
	const key = "VLESSHUB_BRIDGE_RESTORE_ENV_TEST"
	t.Setenv(key, "before")

	if err := restoreEnv(key, "original", true); err != nil {
		t.Fatalf("restore existing variable: %v", err)
	}
	if got := os.Getenv(key); got != "original" {
		t.Fatalf("expected original value, got %q", got)
	}

	if err := restoreEnv(key, "", false); err != nil {
		t.Fatalf("restore unset variable: %v", err)
	}
	if _, exists := os.LookupEnv(key); exists {
		t.Fatal("expected environment variable to be unset")
	}
}
