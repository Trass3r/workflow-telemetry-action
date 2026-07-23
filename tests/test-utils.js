"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractMermaidDiagram = extractMermaidDiagram;
exports.assertValidMermaid = assertValidMermaid;
/* eslint-disable no-console */
const vitest_1 = require("vitest");
// mermaid.parse diagram blocks must not include the fenced-code markers.
function extractMermaidDiagram(markdown) {
    const match = markdown.match(/```mermaid\n([\s\S]*?)```/);
    return match ? match[1] : '';
}
// Accept the mermaid instance as a parameter so callers can control how
// and when it is imported (static vs dynamic import, DOM setup, etc.).
function assertValidMermaid(mermaidInstance, markdown) {
    return __awaiter(this, void 0, void 0, function* () {
        const diagram = extractMermaidDiagram(markdown);
        (0, vitest_1.expect)(diagram.length).toBeGreaterThan(0);
        const result = yield mermaidInstance.parse(diagram, { suppressErrors: true });
        if (result === false) {
            // Parse again without suppressing so we get a helpful error message.
            yield mermaidInstance.parse(diagram);
        }
        (0, vitest_1.expect)(result).not.toBe(false);
    });
}
