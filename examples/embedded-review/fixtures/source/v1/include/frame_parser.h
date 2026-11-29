#ifndef FRAME_PARSER_H
#define FRAME_PARSER_H
#include <stddef.h>
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
int copy_payload(uint8_t *dst, size_t capacity, const uint8_t *src, size_t len);
#ifdef __cplusplus
}
#endif
#endif
