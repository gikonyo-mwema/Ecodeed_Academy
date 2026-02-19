import os
import django
import pymysql
pymysql.install_as_MySQLdb()

# Set up Django environment
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
django.setup()

from services.models import Service

def seed_services():
    services_data = [
        {
            "name": "Environmental Impact Assessment (EIA)",
            "description": "Comprehensive assessment of potential environmental impacts for proposed projects, ensuring compliance with local and international regulations.",
            "category": "Consultancy",
            "price": 1500.00,
            "image": "https://images.unsplash.com/photo-1542601906990-24ccd54b549d?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8ZW52aXJvbm1lbnRhbCUyMGFzc2Vzc21lbnR8ZW58MHx8MHx8fDA%3D",
            "icon": "🌱",
            "is_published": True
        },
        {
            "name": "Sustainability Reporting",
            "description": "Helping organizations measure, manage, and report their environmental, social, and governance (ESG) performance.",
            "category": "Reporting",
            "price": 2000.00,
            "image": "https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTB8fHJlcG9ydGluZ3xlbnwwfHwwfHx8MA%3D%3D",
            "icon": "📊",
            "is_published": True
        },
        {
            "name": "Waste Management Solutions",
            "description": "Developing sustainable waste management strategies to minimize waste generation and maximize recycling and recovery.",
            "category": "Management",
            "price": 1200.00,
            "image": "https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8d2FzdGUlMjBtYW5hZ2VtZW50fGVufDB8fDB8fHww",
            "icon": "♻️",
            "is_published": True
        },
        {
            "name": "Carbon Footprint Analysis",
            "description": "Calculating greenhouse gas emissions and identifying opportunities for reduction to combat climate change.",
            "category": "Analysis",
            "price": 800.00,
            "image": "https://images.unsplash.com/photo-1621255755146-27abf42df882?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8Mnx8Y2FyYm9uJTIwZm9vdHByaW50fGVufDB8fDB8fHww",
            "icon": "👣",
            "is_published": True
        },
        {
            "name": "Ecological Restoration",
            "description": "Designing and implementing projects to restore degraded ecosystems and enhance biodiversity.",
            "category": "Restoration",
            "price": 2500.00,
            "image": "https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=500&auto=format&fit=crop&q=60&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxzZWFyY2h8MTl8fG5hdHVyZXxlbnwwfHwwfHx8MA%3D%3D",
            "icon": "🌳",
            "is_published": True
        }
    ]

    for data in services_data:
        service, created = Service.objects.update_or_create(
            title=data['name'],
            defaults={
                'short_description': data['description'],
                'full_description': data['description'],
                'category': data['category'],
                'price': data['price'],
                'image': data['image'],
                'icon': data.get('icon'),
                'is_published': data['is_published']
            }
        )
        if created:
            print(f"Created service: {service.title}")
        else:
            print(f"Updated service: {service.title}")

if __name__ == '__main__':
    seed_services()
