import os
import django
import random
import pymysql
pymysql.install_as_MySQLdb()

# Set up Django environment
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from django.contrib.auth import get_user_model
from posts.models import Post

User = get_user_model()

def seed_posts():
    # Ensure we have a user to assign posts to
    user, created = User.objects.get_or_create(
        email='admin@example.com',
        defaults={
            'username': 'admin',
            'first_name': 'Admin',
            'last_name': 'User',
            'is_staff': True,
            'is_superuser': True
        }
    )
    if created:
        user.set_password('admin123')
        user.save()
        print(f"Created user: {user.email}")
    else:
        print(f"Using existing user: {user.email}")

    posts_data = [
        {
            "title": "Welcome to Ecodeed Academy",
            "content": "This is the first post on Ecodeed Academy. Stick around for more tutorials.",
            "category": "Education",
            "image": "https://images.unsplash.com/photo-1523050854058-8df90110c9f1?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MXx8dW5pdmVyc2l0eXxlbnwwfHwwfHx8MA%3D%3D"
        },
        {
            "title": "Learning React with Vite",
            "content": "Vite is a build tool that aims to provide a faster and leaner development experience for modern web projects.",
            "category": "Technology",
            "image": "https://images.unsplash.com/photo-1633356122544-f134324a6cee?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8cmVhY3Rqc3xlbnwwfHwwfHx8MA%3D%3D"
        },
        {
            "title": "Django Rest Framework Basics",
            "content": "DRF is a powerful and flexible toolkit for building Web APIs.",
            "category": "Technology",
            "image": "https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8M3x8Y29kaW5nfGVufDB8fDB8fHww"
        },
        {
            "title": "The Future of AI in Coding",
            "content": "AI assistants like Copilot are changing how we write code.",
            "category": "AI",
            "image": "https://images.unsplash.com/photo-1677442136019-21780ecad995?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8OHx8YWl8ZW58MHx8MHx8fDA%3D"
        },
        {
            "title": "Getting Started with Tailwind CSS",
            "content": "Tailwind CSS is a utility-first CSS framework for rapidly building custom user interfaces.",
            "category": "Design",
            "image": "https://images.unsplash.com/photo-1587620962725-abab7fe55159?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8Y29kZXxlbnwwfHwwfHx8MA%3D%3D"
        }
    ]

    for data in posts_data:
        post, created = Post.objects.get_or_create(
            title=data['title'],
            defaults={
                'content': data['content'],
                'category': data['category'],
                'image': data['image'],
                'user': user,
                'views': random.randint(10, 500)
            }
        )
        if created:
            print(f"Created post: {post.title}")
        else:
            print(f"Post already exists: {post.title}")

if __name__ == '__main__':
    seed_posts()
