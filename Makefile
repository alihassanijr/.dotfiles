.PHONY: install check test-pi

WORKERS ?=
BUILD_ONLY ?= 0
PROGRAMS_PATH ?= 
IS_PERSONAL ?= 

all: install

install:
	@NUM_WORKERS=$(WORKERS) \
		BUILD_ONLY=$(BUILD_ONLY) \
		PROGRAMS_PATH=$(PROGRAMS_PATH) \
		IS_PERSONAL=$(IS_PERSONAL) ./install.sh

# Syntax-check every *.sh in the repo (bash/sh/zsh -n, picked from the shebang).
check:
	./installer/check.sh

# Pi extension tests: offline, no Pi process or provider. Needs node with TypeScript support.
test-pi:
	node --test --test-reporter=spec agentfiles/pi/tests/*.test.ts
