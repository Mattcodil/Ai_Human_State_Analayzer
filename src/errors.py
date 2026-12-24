"""Exceptions shared across the application."""


class InvalidImage(ValueError):
    """The uploaded data is not an acceptable image."""


class ModelUnavailable(RuntimeError):
    """A required model file is missing or cannot be loaded."""
